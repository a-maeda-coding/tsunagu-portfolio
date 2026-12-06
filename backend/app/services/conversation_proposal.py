"""会話提案API(POST /persons/{person_id}/conversation-sessions)の業務処理。

認可・DB状態・入力条件・レート制限・AI実行・成功後のsession保存を担当する
(API設計10.1節)。
"""

import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clients.openrouter import LLMConfigError, LLMConnectionError, LLMResponseError
from app.core.exceptions import AppError, ErrorCode
from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
)
from app.schemas.conversation_sessions import ConversationSessionCreateRequest
from app.services.ai.suggestion import generate_proposal
from app.services.authorization import get_owned_person
from app.services.payments import require_recording_access
from app.services.rate_limit import (
    RateLimitConfigError,
    RateLimitExceededError,
    RateLimitUnavailableError,
    check_and_increment,
)

_SESSION_EXISTS_MESSAGE = "既に途中の会話があります。"
_INVALID_PAST_RECORD_MESSAGE = "選択した過去の大切なことばは利用できません。"
_AI_PROPOSAL_FAILED_MESSAGE = "会話提案の生成に失敗しました。"

# acp_items.idはSMALLINTのため、範囲外の整数はDBへ渡さず存在しないものとして扱う。
_SMALLINT_MAX = 32767


def _ensure_no_existing_session(db: Session, person_id: uuid.UUID) -> None:
    existing = db.scalar(
        select(ConversationSession.id).where(ConversationSession.person_id == person_id)
    )
    if existing is not None:
        raise AppError(
            409, ErrorCode.CONVERSATION_SESSION_EXISTS, _SESSION_EXISTS_MESSAGE
        )


def _get_item_with_theme(db: Session, item_id: int) -> tuple[AcpItem, AcpTheme]:
    if abs(item_id) > _SMALLINT_MAX:
        raise AppError(404, ErrorCode.NOT_FOUND)
    row = db.execute(
        select(AcpItem, AcpTheme)
        .join(AcpTheme, AcpTheme.id == AcpItem.theme_id)
        .where(AcpItem.id == item_id)
    ).one_or_none()
    if row is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    return row


def _validate_past_record(
    db: Session, *, person_id: uuid.UUID, record_id: uuid.UUID, theme_id: int
) -> AcpRecord:
    row = db.execute(
        select(AcpRecord, ConversationRecord)
        .join(
            ConversationRecord,
            ConversationRecord.id == AcpRecord.conversation_record_id,
        )
        .where(AcpRecord.id == record_id)
    ).one_or_none()
    if row is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    record, conversation_record = row

    if (
        conversation_record.person_id != person_id
        or record.category != "person_words"
        or conversation_record.invalidated_at is not None
    ):
        raise AppError(400, ErrorCode.INVALID_PAST_RECORD, _INVALID_PAST_RECORD_MESSAGE)

    past_item_theme_id = db.scalar(
        select(AcpItem.theme_id).where(
            AcpItem.id == conversation_record.selected_item_id
        )
    )
    if past_item_theme_id != theme_id:
        raise AppError(400, ErrorCode.INVALID_PAST_RECORD, _INVALID_PAST_RECORD_MESSAGE)

    return record


def create_conversation_session(
    db: Session,
    *,
    user_id: uuid.UUID,
    person_id: uuid.UUID,
    request: ConversationSessionCreateRequest,
) -> ConversationSession:
    get_owned_person(db, user_id, person_id)
    require_recording_access(db, user_id, person_id)
    _ensure_no_existing_session(db, person_id)

    item, theme = _get_item_with_theme(db, request.selected_item_id)

    past_record_text: str | None = None
    if request.selected_past_record_id is not None:
        past_record = _validate_past_record(
            db,
            person_id=person_id,
            record_id=request.selected_past_record_id,
            theme_id=theme.id,
        )
        past_record_text = past_record.text

    # 認証・認可・業務Validation通過後、LLM呼び出し直前にレート制限を判定する
    # (API設計12.3節)
    try:
        check_and_increment(user_id)
    except RateLimitExceededError as exc:
        raise HTTPException(429, headers={"Retry-After": str(exc.retry_after)}) from exc
    except RateLimitUnavailableError as exc:
        raise AppError(
            503, ErrorCode.AI_PROPOSAL_FAILED, _AI_PROPOSAL_FAILED_MESSAGE
        ) from exc
    except RateLimitConfigError as exc:
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc

    try:
        proposal = generate_proposal(
            item=item,
            theme=theme,
            trigger=request.trigger,
            past_record_text=past_record_text,
        )
    except LLMConnectionError as exc:
        raise AppError(
            503, ErrorCode.AI_PROPOSAL_FAILED, _AI_PROPOSAL_FAILED_MESSAGE
        ) from exc
    except LLMResponseError as exc:
        raise AppError(
            502, ErrorCode.AI_PROPOSAL_FAILED, _AI_PROPOSAL_FAILED_MESSAGE
        ) from exc
    except LLMConfigError as exc:
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc

    conversation_session = ConversationSession(
        person_id=person_id,
        selected_item_id=item.id,
        trigger=request.trigger,
        selected_past_record_id=request.selected_past_record_id,
        opening_phrase=proposal.opening_phrase,
        follow_up_phrases=list(proposal.follow_up_phrases),
        current_stage="proposal",
    )
    db.add(conversation_session)
    try:
        db.commit()
    except IntegrityError:
        # 同時リクエストによる競合(person_idのUNIQUE制約)。API設計10.1節
        db.rollback()
        raise AppError(
            409, ErrorCode.CONVERSATION_SESSION_EXISTS, _SESSION_EXISTS_MESSAGE
        ) from None
    db.refresh(conversation_session)
    return conversation_session
