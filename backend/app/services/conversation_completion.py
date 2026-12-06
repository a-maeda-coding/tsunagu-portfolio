"""途中会話の正式保存。

Issue #65。API設計10.7・14.3・14.4節、DB設計10章に対応する。

正式な会話記録(conversation_records)とACP記録(acp_records)の作成、途中会話
(conversation_sessions)の削除を、同じtransactionの中で行う。
commitは呼び出し側(APIのDependency等)で行う。途中で失敗した場合はcommitされないため、
正式保存側の変更はすべて取り消され、途中会話は保持される(API設計14.3節)。

二重保存は、conversation_records.source_session_id(UNIQUE)で防ぐ。
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import AcpRecord, ConversationRecord
from app.services.authorization import (
    get_owned_conversation_record,
    get_owned_conversation_session,
)
from app.services.conversation_sessions import (
    MAX_REFLECTION_NOTE_LENGTH,
    lock_conversation_session,
    validate_ready_for_confirmation,
)
from app.services.payments import require_recording_access

# API設計10.7節。ACP記録として保存する候補のcategory(uncertainは保存しない)
_RECORDABLE_CATEGORIES = frozenset({"person_words", "family_insight"})


@dataclass(frozen=True)
class CompleteResult:
    """正式保存の結果。createdがFalseなら、保存済みの記録を返しただけ(新規作成なし)。"""

    record: ConversationRecord
    created: bool


def _find_record_by_source(
    session: Session, session_id: uuid.UUID
) -> ConversationRecord | None:
    """この途中会話から作られた正式記録を取得する(取消済みも含む)。"""
    return session.scalar(
        select(ConversationRecord)
        .where(ConversationRecord.source_session_id == session_id)
        .execution_options(populate_existing=True)
    )


def _return_existing(
    session: Session, user_id: uuid.UUID, record: ConversationRecord
) -> CompleteResult:
    """保存済みの記録を返す。他ユーザーの記録なら403、取消済みなら409。

    取消済みの場合は、取消の解除・sessionの復活・再保存のいずれも行わない。
    """
    get_owned_conversation_record(session, user_id, record.id)
    if record.invalidated_at is not None:
        raise AppError(
            409, ErrorCode.RECORD_INVALIDATED, "この記録はすでに取り消されています。"
        )
    return CompleteResult(record=record, created=False)


def _validate_note(conversation_note: str | None) -> None:
    """振り返り原文の検証(API設計10.7節の保存前検証)。"""
    if conversation_note is None or conversation_note.strip() == "":
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "振り返り原文を入力してください。"
        )
    if len(conversation_note) > MAX_REFLECTION_NOTE_LENGTH:
        raise AppError(
            422,
            ErrorCode.VALIDATION_ERROR,
            f"conversation_noteは{MAX_REFLECTION_NOTE_LENGTH}文字以内で入力してください。",
        )


def _build_acp_records(record_id: uuid.UUID, draft_candidates: list) -> list[AcpRecord]:
    """保存対象の候補から、ACP記録を作る(API設計10.7節)。

    include_in_record = trueで、categoryがperson_wordsまたはfamily_insightの候補だけを、
    配列順にsort_order = 1, 2, 3...と採番する。draft_idは引き継がない。
    """
    targets = [
        candidate
        for candidate in draft_candidates
        if candidate["include_in_record"]
        and candidate["category"] in _RECORDABLE_CATEGORIES
    ]
    return [
        AcpRecord(
            conversation_record_id=record_id,
            category=candidate["category"],
            text=candidate["text"],
            sort_order=index,
        )
        for index, candidate in enumerate(targets, start=1)
    ]


def complete_session(
    session: Session, session_id: uuid.UUID, user_id: uuid.UUID
) -> CompleteResult:
    """途中会話を正式な会話記録として保存する(API設計10.7節)。

    1. 同じsource_session_idの正式記録があれば、作らずにそれを返す(冪等性)
    2. なければ、途中会話の所有者を確認し、行ロックを取って最新状態を検証する
    3. 正式記録・ACP記録を作成し、途中会話を削除する
    """
    existing = _find_record_by_source(session, session_id)
    if existing is not None:
        return _return_existing(session, user_id, existing)

    try:
        get_owned_conversation_session(session, user_id, session_id)
        conversation_session = lock_conversation_session(session, session_id)
    except AppError as error:
        # 最初の存在確認から、所有者確認・ロック取得までの間に、別の正式保存が
        # 完了して途中会話が削除された場合。404ではなく、冪等性(保存済みの
        # 記録を返す)を優先する。他ユーザーの途中会話(403)は、そのまま再raiseする。
        if error.code == ErrorCode.NOT_FOUND:
            existing = _find_record_by_source(session, session_id)
            if existing is not None:
                return _return_existing(session, user_id, existing)
        raise

    require_recording_access(session, user_id, conversation_session.person_id)

    # ロックを取った後の最新状態で検証する(draft更新・破棄との競合対策)
    _validate_note(conversation_session.conversation_note)
    if conversation_session.current_stage != "confirmation":
        raise AppError(
            409, ErrorCode.INVALID_STAGE, "現在の段階では正式保存できません。"
        )
    draft_candidates = conversation_session.draft_candidates
    validate_ready_for_confirmation(draft_candidates)

    record = ConversationRecord(
        id=uuid.uuid4(),
        source_session_id=conversation_session.id,
        person_id=conversation_session.person_id,
        selected_item_id=conversation_session.selected_item_id,
        conversation_note=conversation_session.conversation_note,
        opening_phrase=conversation_session.opening_phrase,
        follow_up_phrases=list(conversation_session.follow_up_phrases or []),
    )

    try:
        # UNIQUE競合が起きても、transaction全体を巻き込まないようSAVEPOINTで囲む
        with session.begin_nested():
            session.add(record)
            session.flush()
    except IntegrityError:
        # 同時保存で、別のRequestが先に同じsource_session_idの記録を作った場合。
        # 重複は作らず、既存の記録を取り直して返す(500にしない)。
        existing = _find_record_by_source(session, session_id)
        if existing is None:
            raise
        return _return_existing(session, user_id, existing)

    session.add_all(_build_acp_records(record.id, draft_candidates))
    session.delete(conversation_session)
    session.flush()
    return CompleteResult(record=record, created=True)
