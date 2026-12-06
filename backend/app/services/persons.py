"""本人プロフィール(persons)の登録・取得・編集。

Issue #56。API設計7.2〜7.5節、DB設計6.2節に対応する。
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import Person, User, UserPlanState
from app.services.authorization import get_owned_person
from app.services.payments import build_plan_state


def list_persons(session: Session, user_id: uuid.UUID) -> list[Person]:
    """本人一覧を取得する(API設計7.3節)。"""
    return list(session.scalars(select(Person).where(Person.user_id == user_id)))


def get_person(session: Session, person_id: uuid.UUID, user_id: uuid.UUID) -> Person:
    """指定した本人プロフィールを取得する(API設計7.4節)。"""
    return get_owned_person(session, user_id, person_id)


_ALLOWED_RELATIONSHIPS = frozenset({"mother", "father", "spouse", "other"})
_MAX_DISPLAY_NAME_LENGTH = 30
_MAX_PERSON_COUNT = 3


def update_person(
    session: Session,
    person_id: uuid.UUID,
    user_id: uuid.UUID,
    display_name: str | None,
    relationship: str | None,
) -> Person:
    """本人プロフィールを修正する(API設計7.5節)。display_name・relationshipは
    それぞれ未指定(None)なら変更しない。
    """
    if display_name is None and relationship is None:
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "更新する項目を指定してください。"
        )

    person = get_owned_person(session, user_id, person_id)

    if display_name is not None:
        normalized_name = display_name.strip()
        if not normalized_name or len(normalized_name) > _MAX_DISPLAY_NAME_LENGTH:
            raise AppError(
                422,
                ErrorCode.VALIDATION_ERROR,
                f"display_nameは1文字以上{_MAX_DISPLAY_NAME_LENGTH}文字以内で入力してください。",
            )
        person.display_name = normalized_name

    if relationship is not None:
        if relationship not in _ALLOWED_RELATIONSHIPS:
            raise AppError(
                422, ErrorCode.VALIDATION_ERROR, "relationshipの値が不正です。"
            )
        person.relationship = relationship

    session.flush()
    return person


def create_person(
    session: Session,
    user_id: uuid.UUID,
    display_name: str,
    relationship: str,
) -> Person:
    """本人プロフィールを登録する(API設計7.2節)。

    DB設計16.2節のロック順序(users→user_plan_states)に合わせて現在の人数と
    利用資格を判定し、初回無料登録では本人と無料対象を同じtransactionで保存する。
    """
    normalized_name = display_name.strip()
    if not normalized_name or len(normalized_name) > _MAX_DISPLAY_NAME_LENGTH:
        raise AppError(
            422,
            ErrorCode.VALIDATION_ERROR,
            f"display_nameは1文字以上{_MAX_DISPLAY_NAME_LENGTH}文字以内で入力してください。",
        )
    if relationship not in _ALLOWED_RELATIONSHIPS:
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "relationshipの値が不正です。")

    session.execute(
        select(User).where(User.id == user_id).with_for_update()
    ).scalar_one()

    person_count = session.scalar(
        select(func.count()).select_from(Person).where(Person.user_id == user_id)
    )
    if person_count >= _MAX_PERSON_COUNT:
        raise AppError(
            409, ErrorCode.PERSON_LIMIT_REACHED, "本人の登録上限に達しています。"
        )

    plan_state = build_plan_state(session, user_id)
    if person_count > 0 and not plan_state.can_add_person:
        raise AppError(
            403,
            ErrorCode.FAMILY_PLAN_REQUIRED,
            "本人を追加するには、つなぐプラスが必要です。",
        )

    person = Person(
        user_id=user_id, display_name=normalized_name, relationship=relationship
    )
    session.add(person)
    session.flush()

    if person_count == 0:
        state = session.execute(
            select(UserPlanState)
            .where(UserPlanState.user_id == user_id)
            .with_for_update()
        ).scalar_one()
        state.free_person_id = person.id
        state.free_selection_epoch = state.selection_epoch
        session.flush()
    return person
