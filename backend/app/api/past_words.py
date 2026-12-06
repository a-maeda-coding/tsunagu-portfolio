"""過去の「大切なことば」のendpoint(API設計9.1節)。

判断・検証はapp.services.past_wordsに委ね、ここではDependencyの解決と
Responseへの詰め替えだけを行う。
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import User
from app.schemas.past_words import PastWord, PastWordsResponse
from app.services import past_words as service

router = APIRouter()


@router.get("/persons/{person_id}/past-words", response_model=PastWordsResponse)
def list_past_words(
    person_id: uuid.UUID,
    theme_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PastWordsResponse:
    rows = service.list_past_words(db, person_id, user.id, theme_id)
    return PastWordsResponse(
        past_words=[
            PastWord(id=record_id, text=text, recorded_at=recorded_at)
            for record_id, text, recorded_at in rows
        ]
    )
