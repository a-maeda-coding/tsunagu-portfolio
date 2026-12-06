"""会話整理API(POST /conversation-sessions/{session_id}/organize)の業務処理。

Issue #64。API設計10.5・12.2・14.2節に対応する。認可・DB状態・原文保存・
レート制限・AI実行・draft変換・保存・stage更新を担当する(directory-structure 4.1)。

AI整理が失敗しても振り返り原文を失わないよう、原文はAI通信より前に保存して
commitする。そのため他のServiceと異なり、commitは本モジュールで行う
(原文保存と、AI成功後の結果保存の2回)。

同一sessionのAI整理は、Redisのロック(SET NX＋TTL)で同時に1件だけにする。
ロックを取れない後続Requestは、原文を保存せず、AIも実行せずに409 AI_PROCESSINGを返す。
PATCH .../reflectionはこのロックの対象外のため、結果の保存時に原文が変わっていないかを
行ロック下で確認し、変わっていれば409 CONVERSATION_NOTE_CHANGEDとする。
"""

import logging
import uuid

from fastapi import HTTPException
from redis import AuthenticationError, RedisError
from redis import ConnectionError as RedisConnectionError
from redis import TimeoutError as RedisTimeoutError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clients.openrouter import LLMConfigError, LLMConnectionError, LLMResponseError
from app.clients.redis import RedisConfigError, get_redis_client
from app.core.exceptions import AppError, ErrorCode
from app.db.models import AcpItem, AcpTheme, ConversationSession
from app.services.ai.organization import generate_organization
from app.services.ai.schemas import OrganizationCandidate
from app.services.authorization import get_owned_conversation_session
from app.services.conversation_sessions import (
    MAX_REFLECTION_NOTE_LENGTH,
    lock_conversation_session,
)
from app.services.payments import require_recording_access
from app.services.rate_limit import (
    RateLimitConfigError,
    RateLimitExceededError,
    RateLimitUnavailableError,
    check_and_increment,
)

logger = logging.getLogger("app.services.conversation_organization")

_AI_ORGANIZATION_FAILED_MESSAGE = "会話の整理に失敗しました。"
# API設計10.5節の文言
_AI_PROCESSING_MESSAGE = (
    "AIによる整理処理を実行中です。しばらくしてから現在の状態を確認してください。"
)
_INVALID_STAGE_MESSAGE = "現在の段階では会話の整理を実行できません。"
_NOTE_CHANGED_MESSAGE = (
    "振り返りの内容が更新されたため、整理結果を保存しませんでした。"
    "最新の内容でもう一度整理してください。"
)

# AI整理中ロックの有効期間。OpenRouterのtimeout(既定30秒)より十分長くし、
# 処理中にロックが切れて同時実行されないようにする。プロセスが異常終了して
# ロックを解放できなかった場合も、この時間が過ぎれば再実行できる
_LOCK_TTL_SECONDS = 180

# 自分が取得したロックだけを解放する(期限切れ後に別Requestが取ったロックを消さない)
_RELEASE_LOCK_SCRIPT = """
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
end
return 0
"""

# API設計12.2節。AI生成候補のinclude_in_record初期値
_INITIAL_INCLUDE_IN_RECORD = {
    "person_words": True,
    "family_insight": True,
    "uncertain": False,
}


def _lock_key(session_id: uuid.UUID) -> str:
    return f"ai_organization_lock:{session_id}"


def _acquire_lock(session_id: uuid.UUID) -> str:
    """AI整理中ロックを取得し、解放用のtokenを返す。

    取得できなければ409 AI_PROCESSING。Redisの一時的な障害は503
    AI_ORGANIZATION_FAILED(レート制限を判定できない場合と同じ扱い)、
    設定不備等は500とする。
    """
    token = str(uuid.uuid4())
    try:
        acquired = get_redis_client().set(
            _lock_key(session_id), token, nx=True, ex=_LOCK_TTL_SECONDS
        )
    except RedisConfigError as exc:
        logger.error("redis configuration error")
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc
    except AuthenticationError as exc:
        logger.error("redis authentication failed")
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc
    except (RedisConnectionError, RedisTimeoutError) as exc:
        logger.warning("redis organization lock failed type=%s", type(exc).__name__)
        raise AppError(
            503, ErrorCode.AI_ORGANIZATION_FAILED, _AI_ORGANIZATION_FAILED_MESSAGE
        ) from exc
    except RedisError as exc:
        logger.error("redis unexpected error type=%s", type(exc).__name__)
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc

    if not acquired:
        raise AppError(409, ErrorCode.AI_PROCESSING, _AI_PROCESSING_MESSAGE)
    return token


def _release_lock(session_id: uuid.UUID, token: str) -> None:
    # 解放に失敗しても処理結果は確定済みのため、応答は変えない(TTLで自然に解放される)
    try:
        get_redis_client().eval(_RELEASE_LOCK_SCRIPT, 1, _lock_key(session_id), token)
    except (RedisConfigError, RedisError) as exc:
        logger.warning("redis organization unlock failed type=%s", type(exc).__name__)


def _validate_note(conversation_note: str) -> None:
    if not conversation_note.strip():
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "振り返り原文を入力してください。"
        )
    if len(conversation_note) > MAX_REFLECTION_NOTE_LENGTH:
        raise AppError(
            422,
            ErrorCode.VALIDATION_ERROR,
            f"conversation_noteは{MAX_REFLECTION_NOTE_LENGTH}文字以内で入力してください。",
        )


def _lock_reflection_session(db: Session, session_id: uuid.UUID) -> ConversationSession:
    conversation_session = lock_conversation_session(db, session_id)
    if conversation_session.current_stage != "reflection":
        raise AppError(409, ErrorCode.INVALID_STAGE, _INVALID_STAGE_MESSAGE)
    return conversation_session


def _save_note_first(
    db: Session, session_id: uuid.UUID, conversation_note: str
) -> tuple[AcpTheme, AcpItem]:
    """stageを確認して原文を保存・commitし、AIへ渡すテーマ・項目を返す。

    AIの応答待ちの間にDBのtransactionを開いたままにしないよう、テーマ・項目は
    commit前に読み込んでSessionから切り離す。
    """
    # 失敗時のrollbackは、Requestの終了時にget_db()のSessionが閉じる際に行われる
    conversation_session = _lock_reflection_session(db, session_id)
    theme, item = db.execute(
        select(AcpTheme, AcpItem)
        .join(AcpItem, AcpItem.theme_id == AcpTheme.id)
        .where(AcpItem.id == conversation_session.selected_item_id)
    ).one()
    conversation_session.conversation_note = conversation_note
    db.expunge(theme)
    db.expunge(item)
    db.commit()
    return theme, item


def _check_rate_limit(user_id: uuid.UUID) -> None:
    # 原文保存後・LLM呼び出し直前に判定する(API設計10.5・12.3節)
    try:
        check_and_increment(user_id)
    except RateLimitExceededError as exc:
        raise HTTPException(429, headers={"Retry-After": str(exc.retry_after)}) from exc
    except RateLimitUnavailableError as exc:
        raise AppError(
            503, ErrorCode.AI_ORGANIZATION_FAILED, _AI_ORGANIZATION_FAILED_MESSAGE
        ) from exc
    except RateLimitConfigError as exc:
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc


def _run_organization(
    *, theme: AcpTheme, item: AcpItem, conversation_note: str
) -> list[OrganizationCandidate]:
    try:
        return generate_organization(
            theme=theme, item=item, conversation_note=conversation_note
        )
    except LLMConnectionError as exc:
        raise AppError(
            503, ErrorCode.AI_ORGANIZATION_FAILED, _AI_ORGANIZATION_FAILED_MESSAGE
        ) from exc
    except LLMResponseError as exc:
        # AI出力の構造不正(必須項目欠落・型不正・許可値違反・文字数超過等)を含む
        raise AppError(
            502, ErrorCode.AI_ORGANIZATION_FAILED, _AI_ORGANIZATION_FAILED_MESSAGE
        ) from exc
    except LLMConfigError as exc:
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc


def to_draft_candidates(candidates: list[OrganizationCandidate]) -> list[dict]:
    """AI出力をアプリ用draft_candidatesへ変換する(API設計12.2節)。

    各候補にUUID形式のdraft_idとcategory別のinclude_in_record初期値を付与する。
    source_typeは一時利用のみで、draft_candidatesには含めない。
    """
    return [
        {
            "draft_id": str(uuid.uuid4()),
            "text": candidate.text,
            "category": candidate.category,
            "include_in_record": _INITIAL_INCLUDE_IN_RECORD[candidate.category],
        }
        for candidate in candidates
    ]


def _save_result(
    db: Session,
    session_id: uuid.UUID,
    conversation_note: str,
    draft_candidates: list[dict],
) -> ConversationSession:
    # AI処理中に途中会話が破棄された場合等は、ここで404／409になる
    conversation_session = _lock_reflection_session(db, session_id)
    # AI処理中にPATCH .../reflectionで原文が更新された場合、AIへ渡した原文と
    # 保存済みの最新原文が食い違う。古い原文から生成した候補を最新原文と組み合わせて
    # 保存しないよう、候補・stageは更新せず409とする(最新原文はそのまま残す)
    if conversation_session.conversation_note != conversation_note:
        raise AppError(409, ErrorCode.CONVERSATION_NOTE_CHANGED, _NOTE_CHANGED_MESSAGE)
    conversation_session.draft_candidates = draft_candidates
    conversation_session.current_stage = "review"
    db.commit()
    return conversation_session


def organize_session(
    db: Session,
    session_id: uuid.UUID,
    user_id: uuid.UUID,
    conversation_note: str,
) -> ConversationSession:
    """原文を保存してから会話整理AIを実行し、成功時のみ候補を保存してreviewへ進める。

    AI整理が失敗した場合(429・502・503等)も、保存済みの原文は残し、
    current_stage = reflection・draft_candidatesは変更しない。
    """
    owned = get_owned_conversation_session(db, user_id, session_id)
    _validate_note(conversation_note)
    require_recording_access(db, user_id, owned.person_id)

    token = _acquire_lock(session_id)
    try:
        theme, item = _save_note_first(db, session_id, conversation_note)
        _check_rate_limit(user_id)
        candidates = _run_organization(
            theme=theme, item=item, conversation_note=conversation_note
        )
        conversation_session = _save_result(
            db, session_id, conversation_note, to_draft_candidates(candidates)
        )
    finally:
        _release_lock(session_id, token)

    logger.info("conversation organization succeeded candidates=%d", len(candidates))
    return conversation_session
