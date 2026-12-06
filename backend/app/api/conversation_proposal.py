"""会話提案API(API設計10.1節)。"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import ConversationSession, User
from app.schemas.conversation_sessions import (
    ConversationSessionCreateRequest,
    ConversationSessionResponse,
)
from app.services.conversation_proposal import create_conversation_session

router = APIRouter()


@router.post(
    "/persons/{person_id}/conversation-sessions",
    response_model=ConversationSessionResponse,
    status_code=201,
)
def propose_conversation(
    person_id: uuid.UUID,
    request: ConversationSessionCreateRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ConversationSession:
    return create_conversation_session(
        db, user_id=user.id, person_id=person_id, request=request
    )
