"""途中会話の正式保存のendpoint(API設計10.7節)。

判断・検証はapp.services.conversation_completionに委ね、ここではDependencyの解決、
Responseへの詰め替え、commitの実行、処理結果のログ出力だけを行う。

ログ(ログ設計4.1・6・8章): 処理結果(created／existing／rollback)と、安全な例外種別
だけを記録する。ACP本文・原文・各ID・DB parameter・例外のメッセージは出さない。
"""

import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.exceptions import AppError
from app.db.models import User
from app.schemas.conversation_completion import ConversationCompleteResponse
from app.services import conversation_completion as service

logger = logging.getLogger("app.api.conversation_completion")

router = APIRouter()


@router.post(
    "/conversation-sessions/{session_id}/complete",
    response_model=ConversationCompleteResponse,
    status_code=status.HTTP_201_CREATED,
)
def complete_conversation_session(
    session_id: uuid.UUID,
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ConversationCompleteResponse:
    try:
        result = service.complete_session(db, session_id, user.id)
        db.commit()
    except AppError:
        # 業務上のエラー(403・404・409・422等)。正式保存側は何も確定していない。
        # 結果は、共通のエラーログ(app.api.errors)に記録される。
        raise
    except Exception as error:
        # 想定外の失敗(DB確定の失敗を含む)。正式保存側の変更を取り消した後に、
        # 結果と安全な例外種別だけを記録する(メッセージ・stack traceは出さない)。
        db.rollback()
        logger.error(
            "conversation complete failed result=rollback error_type=%s",
            type(error).__name__,
        )
        raise
    logger.info(
        "conversation complete result=%s", "created" if result.created else "existing"
    )
    if not result.created:
        # 保存済みの記録を返す場合は、新規作成(201)ではなく200
        response.status_code = status.HTTP_200_OK
    return ConversationCompleteResponse(
        record_id=result.record.id, created_at=result.record.created_at
    )
