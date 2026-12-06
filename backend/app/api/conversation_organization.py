"""会話整理APIのendpoint(API設計10.5節)。

判断・検証・commitはapp.services.conversation_organizationに委ね(原文をAI通信より
先にcommitする必要があるため)、ここではDependencyの解決とResponseへの詰め替えだけを行う。
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import User
from app.schemas.conversation_organization import OrganizeRequest, OrganizeResponse
from app.services import conversation_organization as service

router = APIRouter()


@router.post(
    "/conversation-sessions/{session_id}/organize",
    response_model=OrganizeResponse,
)
def organize_conversation_session(
    session_id: uuid.UUID,
    body: OrganizeRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> OrganizeResponse:
    organized = service.organize_session(
        db, session_id, user.id, body.conversation_note
    )
    return OrganizeResponse(
        draft_candidates=organized.draft_candidates,
        current_stage=organized.current_stage,
    )
