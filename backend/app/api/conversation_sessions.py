"""途中会話(conversation_sessions)のendpoint(API設計10.2〜10.4・10.6・10.8節)。

判断・検証はapp.services.conversation_sessionsに委ね、ここではDependencyの解決と
commitの実行だけを行う。
"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import User
from app.schemas.conversation_sessions import (
    DraftUpdateRequest,
    DraftUpdateResponse,
    ReflectionUpdateRequest,
    ReflectionUpdateResponse,
    SessionGetResponse,
    SessionSummaryResponse,
    StageUpdateRequest,
    StageUpdateResponse,
)
from app.services import conversation_sessions as service

router = APIRouter()


@router.get(
    "/persons/{person_id}/conversation-session",
    response_model=SessionGetResponse | SessionSummaryResponse,
)
def get_conversation_session(
    person_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    view: Literal["summary", "full"] = "full",
) -> SessionGetResponse | SessionSummaryResponse:
    if view == "summary":
        summary, recording_access = service.get_session_summary(db, person_id, user.id)
        return SessionSummaryResponse(
            has_session=summary is not None,
            session_id=summary.id if summary is not None else None,
            current_stage=summary.current_stage if summary is not None else None,
            updated_at=summary.updated_at if summary is not None else None,
            recording_access=recording_access,
        )
    session = service.get_session(db, person_id, user.id)
    return SessionGetResponse(session=session)


@router.patch(
    "/conversation-sessions/{session_id}/stage",
    response_model=StageUpdateResponse,
)
def update_conversation_session_stage(
    session_id: uuid.UUID,
    body: StageUpdateRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> StageUpdateResponse:
    updated = service.update_stage(db, session_id, user.id, body.current_stage)
    db.commit()
    return StageUpdateResponse.model_validate(updated)


@router.patch(
    "/conversation-sessions/{session_id}/reflection",
    response_model=ReflectionUpdateResponse,
)
def update_conversation_session_reflection(
    session_id: uuid.UUID,
    body: ReflectionUpdateRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ReflectionUpdateResponse:
    updated = service.save_reflection(db, session_id, user.id, body.conversation_note)
    db.commit()
    return ReflectionUpdateResponse.model_validate(updated)


@router.patch(
    "/conversation-sessions/{session_id}/draft",
    response_model=DraftUpdateResponse,
)
def update_conversation_session_draft(
    session_id: uuid.UUID,
    body: DraftUpdateRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> DraftUpdateResponse:
    candidates = [candidate.model_dump() for candidate in body.draft_candidates]
    updated = service.save_draft(db, session_id, user.id, candidates)
    db.commit()
    return DraftUpdateResponse(
        draft_candidates=updated.draft_candidates, current_stage=updated.current_stage
    )


@router.delete(
    "/conversation-sessions/{session_id}",
    status_code=204,
)
def delete_conversation_session(
    session_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    service.discard_session(db, session_id, user.id)
    db.commit()
