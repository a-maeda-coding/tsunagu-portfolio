"""所有者確認の共通処理のテスト。ID差し替えによる他ユーザーのデータへのアクセスを拒否する。"""

import uuid
from dataclasses import dataclass

import pytest
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import (
    AcpItem,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    Person,
    User,
)
from app.services.authorization import (
    get_owned_conversation_record,
    get_owned_conversation_session,
    get_owned_person,
)


@dataclass
class Owned:
    user: User
    person: Person
    conversation_session: ConversationSession
    conversation_record: ConversationRecord


def _create_owned(db_session: Session, item: AcpItem, label: str) -> Owned:
    user = User(firebase_uid=f"test-firebase-uid-authz-{label}-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    person = Person(user_id=user.id, display_name="テスト本人", relationship="other")
    db_session.add(person)
    db_session.flush()
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=item.id,
        opening_phrase="架空の話しかけ方",
        follow_up_phrases=[],
        current_stage="proposal",
    )
    conversation_record = ConversationRecord(
        source_session_id=uuid.uuid4(),
        person_id=person.id,
        selected_item_id=item.id,
        conversation_note="架空の振り返り",
        opening_phrase="架空の話しかけ方",
        follow_up_phrases=[],
    )
    db_session.add_all([conversation_session, conversation_record])
    db_session.flush()
    return Owned(user, person, conversation_session, conversation_record)


@pytest.fixture
def item(db_session: Session) -> AcpItem:
    theme = AcpTheme(id=901, code="test_theme", name="テストテーマ", sort_order=901)
    db_session.add(theme)
    db_session.flush()
    item = AcpItem(
        id=901,
        theme_id=901,
        code="test_item",
        name="テスト項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()
    return item


@pytest.fixture
def mine(db_session: Session, item: AcpItem) -> Owned:
    return _create_owned(db_session, item, "mine")


@pytest.fixture
def others(db_session: Session, item: AcpItem) -> Owned:
    return _create_owned(db_session, item, "others")


def assert_app_error(exc_info: pytest.ExceptionInfo[AppError], status: int) -> None:
    code = {403: ErrorCode.ACCESS_DENIED, 404: ErrorCode.NOT_FOUND}[status]
    assert exc_info.value.status_code == status
    assert exc_info.value.code == code


def test_owner_can_get_own_person_session_and_record(
    db_session: Session, mine: Owned
) -> None:
    user_id = mine.user.id

    assert get_owned_person(db_session, user_id, mine.person.id) is mine.person
    assert (
        get_owned_conversation_session(
            db_session, user_id, mine.conversation_session.id
        )
        is mine.conversation_session
    )
    assert (
        get_owned_conversation_record(db_session, user_id, mine.conversation_record.id)
        is mine.conversation_record
    )


def test_other_users_person_is_denied(
    db_session: Session, mine: Owned, others: Owned
) -> None:
    with pytest.raises(AppError) as exc_info:
        get_owned_person(db_session, mine.user.id, others.person.id)
    assert_app_error(exc_info, 403)


def test_other_users_conversation_session_is_denied(
    db_session: Session, mine: Owned, others: Owned
) -> None:
    with pytest.raises(AppError) as exc_info:
        get_owned_conversation_session(
            db_session, mine.user.id, others.conversation_session.id
        )
    assert_app_error(exc_info, 403)


def test_other_users_conversation_record_is_denied(
    db_session: Session, mine: Owned, others: Owned
) -> None:
    with pytest.raises(AppError) as exc_info:
        get_owned_conversation_record(
            db_session, mine.user.id, others.conversation_record.id
        )
    assert_app_error(exc_info, 403)


@pytest.mark.parametrize(
    "getter",
    [
        get_owned_person,
        get_owned_conversation_session,
        get_owned_conversation_record,
    ],
)
def test_missing_resource_is_not_found(
    db_session: Session, mine: Owned, getter
) -> None:
    with pytest.raises(AppError) as exc_info:
        getter(db_session, mine.user.id, uuid.uuid4())
    assert_app_error(exc_info, 404)
