"""途中会話(conversation_sessions)の取得・stage更新・振り返り保存・候補保存・破棄。

Issue #59。API設計10.2〜10.4・10.6・10.8節、DB設計6.5節に対応する。

各関数はSessionを受け取り、commitは呼び出し側(APIのDependency等)で行う。
所有者確認は#54の`app.services.authorization`を利用する。
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import ConversationSession
from app.services.authorization import (
    get_owned_conversation_session,
    get_owned_person,
)
from app.services.payments import get_recording_access, require_recording_access

# API設計13.2節で許可された、Frontendから呼び出せるstage遷移。
# reflection→reviewは、会話整理AI(#64)の成功時にBackendが内部で更新するため、
# ここには含めない。
_ALLOWED_STAGE_TRANSITIONS: dict[str, frozenset[str]] = {
    "proposal": frozenset({"reflection"}),
    "review": frozenset({"confirmation"}),
    "confirmation": frozenset({"review"}),
}

# DB設計6.5節のcurrent_stage CHECK制約と同じ値。
_VALID_STAGES = frozenset({"proposal", "reflection", "review", "confirmation"})

# API設計4.8節。conversation_note(振り返り原文)の最大文字数。
MAX_REFLECTION_NOTE_LENGTH = 800

# API設計10.6節。整理候補のcategoryの許可値と、textの最大文字数。
_ALLOWED_CANDIDATE_CATEGORIES = frozenset(
    {"person_words", "family_insight", "uncertain"}
)
_MAX_CANDIDATE_TEXT_LENGTH = 300
_REQUIRED_CANDIDATE_KEYS = {"draft_id", "text", "category", "include_in_record"}


@dataclass(frozen=True)
class SessionSummary:
    id: uuid.UUID
    current_stage: str
    updated_at: datetime


def _validate_candidate_shape(candidate: object, seen_draft_ids: set[str]) -> None:
    """整理候補1件の形式(必須キー・draft_id・category・text)を検証する。

    review→confirmation時(validate_ready_for_confirmation)と
    draft保存時(_validate_draft_candidates)の、両方から呼び出す共通処理。
    """
    if (
        not isinstance(candidate, dict)
        or not _REQUIRED_CANDIDATE_KEYS <= candidate.keys()
    ):
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "整理候補の形式が不正です。")

    draft_id = candidate["draft_id"]
    if not isinstance(draft_id, str):
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "draft_idの形式が不正です。")
    try:
        uuid.UUID(draft_id)
    except ValueError:
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "draft_idの形式が不正です。"
        ) from None
    if draft_id in seen_draft_ids:
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "draft_idが重複しています。")
    seen_draft_ids.add(draft_id)

    category = candidate["category"]
    if not isinstance(category, str) or category not in _ALLOWED_CANDIDATE_CATEGORIES:
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "categoryの値が不正です。")

    if not isinstance(candidate["include_in_record"], bool):
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "include_in_recordの形式が不正です。"
        )

    text = candidate["text"]
    if not isinstance(text, str) or text.strip() == "":
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "textを入力してください。")
    if len(text) > _MAX_CANDIDATE_TEXT_LENGTH:
        raise AppError(
            422,
            ErrorCode.VALIDATION_ERROR,
            f"textは{_MAX_CANDIDATE_TEXT_LENGTH}文字以内で入力してください。",
        )


def validate_ready_for_confirmation(draft_candidates: list | None) -> None:
    """review→confirmationへ進めるか(API設計10.3節)を検証する。

    保存対象候補のデータ形式は、_validate_candidate_shape(draft保存時と共通)で
    確認する。uncertain + include_in_record = true は、ここでのみ拒否する。
    """
    if draft_candidates is None:
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "整理候補が保存されていません。"
        )
    if not isinstance(draft_candidates, list):
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "整理候補の形式が不正です。")

    seen_draft_ids: set[str] = set()
    for candidate in draft_candidates:
        _validate_candidate_shape(candidate, seen_draft_ids)
        if candidate["category"] == "uncertain" and candidate["include_in_record"]:
            raise AppError(
                422, ErrorCode.VALIDATION_ERROR, "分類が未定の候補が含まれています。"
            )


def _validate_draft_candidates(draft_candidates: list) -> None:
    """draft保存時の候補一覧を検証する(API設計10.6節)。

    review→confirmation時の検証(validate_ready_for_confirmation)と異なり、
    uncertain + include_in_record = true は途中保存として許可する。
    """
    seen_draft_ids: set[str] = set()
    for candidate in draft_candidates:
        _validate_candidate_shape(candidate, seen_draft_ids)


def lock_conversation_session(
    session: Session, session_id: uuid.UUID
) -> ConversationSession:
    """行ロックを取得し、最新状態のConversationSessionを返す。

    get_owned_conversation_session()による存在・所有者確認の後に呼び出す。
    確認からcommitまでの間に別リクエストが割り込み、古い状態を基にした
    更新が成立しないよう、実際に読み書きする直前でロックを取得する。

    populate_existing=Trueが必要な理由: get_owned_conversation_session()が
    ロックなしで読み込んだ結果がSessionのidentity mapに残っていた場合、
    このSELECTだけでは既存オブジェクトの属性が上書きされず、古い値を
    見たまま判定してしまう(複数名のレビュー指摘、実際に
    隔離環境で再現された)。
    """
    conversation_session = session.execute(
        select(ConversationSession)
        .where(ConversationSession.id == session_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if conversation_session is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    return conversation_session


def get_session(
    session: Session, person_id: uuid.UUID, user_id: uuid.UUID
) -> ConversationSession | None:
    """本人の途中会話を取得する(API設計10.2節)。存在しない場合はNone(正常)。"""
    get_owned_person(session, user_id, person_id)
    conversation_session = session.scalar(
        select(ConversationSession).where(ConversationSession.person_id == person_id)
    )
    if conversation_session is not None:
        require_recording_access(session, user_id, person_id)
    return conversation_session


def get_session_summary(
    session: Session, person_id: uuid.UUID, user_id: uuid.UUID
) -> tuple[SessionSummary | None, str]:
    """本人ホーム向けに本文を返さず、存在と現在の利用可否だけを返す。"""
    get_owned_person(session, user_id, person_id)
    row = session.execute(
        select(
            ConversationSession.id,
            ConversationSession.current_stage,
            ConversationSession.updated_at,
        ).where(ConversationSession.person_id == person_id)
    ).one_or_none()
    conversation_session = (
        SessionSummary(
            id=row.id,
            current_stage=row.current_stage,
            updated_at=row.updated_at,
        )
        if row is not None
        else None
    )
    access = get_recording_access(session, user_id, person_id)
    return conversation_session, access.value


def update_stage(
    session: Session,
    session_id: uuid.UUID,
    user_id: uuid.UUID,
    new_stage: str,
) -> ConversationSession:
    """current_stageを更新する(API設計10.3節)。"""
    if new_stage not in _VALID_STAGES:
        raise AppError(422, ErrorCode.VALIDATION_ERROR, "current_stageの値が不正です。")

    owned = get_owned_conversation_session(session, user_id, session_id)
    require_recording_access(session, user_id, owned.person_id)
    conversation_session = lock_conversation_session(session, session_id)
    allowed = _ALLOWED_STAGE_TRANSITIONS.get(
        conversation_session.current_stage, frozenset()
    )
    if new_stage not in allowed:
        raise AppError(
            409,
            ErrorCode.INVALID_STAGE_TRANSITION,
            "現在の段階からは指定された段階へ進めません。",
        )

    if conversation_session.current_stage == "review" and new_stage == "confirmation":
        validate_ready_for_confirmation(conversation_session.draft_candidates)

    conversation_session.current_stage = new_stage
    session.flush()
    return conversation_session


def save_reflection(
    session: Session,
    session_id: uuid.UUID,
    user_id: uuid.UUID,
    conversation_note: str | None,
) -> ConversationSession:
    """振り返り原文を途中保存する(API設計10.4節)。stageはreflectionのまま。"""
    owned = get_owned_conversation_session(session, user_id, session_id)
    require_recording_access(session, user_id, owned.person_id)
    conversation_session = lock_conversation_session(session, session_id)
    if conversation_session.current_stage != "reflection":
        raise AppError(
            409, ErrorCode.INVALID_STAGE, "現在の段階では振り返りを保存できません。"
        )

    if conversation_note is not None and conversation_note.strip() == "":
        normalized_note = None
    else:
        normalized_note = conversation_note

    if (
        normalized_note is not None
        and len(normalized_note) > MAX_REFLECTION_NOTE_LENGTH
    ):
        raise AppError(
            422,
            ErrorCode.VALIDATION_ERROR,
            f"conversation_noteは{MAX_REFLECTION_NOTE_LENGTH}文字以内で入力してください。",
        )

    conversation_session.conversation_note = normalized_note
    session.flush()
    return conversation_session


def save_draft(
    session: Session,
    session_id: uuid.UUID,
    user_id: uuid.UUID,
    draft_candidates: list,
) -> ConversationSession:
    """整理候補一覧を途中保存する(API設計10.6節)。stageはreviewのまま。

    sort_order(表示順)はここでは採番しない(正式保存時にBackendが付与する)。
    """
    owned = get_owned_conversation_session(session, user_id, session_id)
    require_recording_access(session, user_id, owned.person_id)
    conversation_session = lock_conversation_session(session, session_id)
    if conversation_session.current_stage != "review":
        raise AppError(
            409, ErrorCode.INVALID_STAGE, "現在の段階では整理候補を保存できません。"
        )

    _validate_draft_candidates(draft_candidates)

    conversation_session.draft_candidates = draft_candidates
    session.flush()
    return conversation_session


def discard_session(
    session: Session, session_id: uuid.UUID, user_id: uuid.UUID
) -> None:
    """正式保存前の途中会話を物理削除する(API設計10.8節)。"""
    owned = get_owned_conversation_session(session, user_id, session_id)
    require_recording_access(session, user_id, owned.person_id)
    conversation_session = lock_conversation_session(session, session_id)
    session.delete(conversation_session)
    session.flush()
