"""正式な会話記録のendpoint(API設計11.1〜11.3節)。

判断・検証はapp.services.conversation_recordsに委ね、ここではDependencyの解決、
Responseへの詰め替え、commitの実行だけを行う。
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import User
from app.schemas.conversation_records import (
    AcpRecordEntry,
    ConversationRecordDetailResponse,
    ConversationRecordInvalidateResponse,
    ConversationRecordListResponse,
    ConversationRecordSummary,
    ConversationSuggestion,
    SelectedItemRef,
    ThemeRef,
)
from app.services import conversation_records as service

router = APIRouter()


def _to_entries(rows: list) -> list[AcpRecordEntry]:
    return [
        AcpRecordEntry(id=row.id, text=row.text, sort_order=row.sort_order)
        for row in rows
    ]


@router.get(
    "/persons/{person_id}/conversation-records",
    response_model=ConversationRecordListResponse,
)
def list_conversation_records(
    person_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int | None, Query(ge=1)] = None,
    has_person_words: bool = False,
) -> ConversationRecordListResponse:
    summaries = service.list_records(db, person_id, user.id, limit, has_person_words)
    return ConversationRecordListResponse(
        records=[
            ConversationRecordSummary(
                id=s.record.id,
                created_at=s.record.created_at,
                theme=ThemeRef(id=s.theme.id, name=s.theme.name),
                selected_item=SelectedItemRef(id=s.item.id, name=s.item.name),
                person_words=s.person_words,
                has_reflection_only=s.has_reflection_only,
            )
            for s in summaries
        ]
    )


@router.get(
    "/conversation-records/{record_id}",
    response_model=ConversationRecordDetailResponse,
)
def get_conversation_record(
    record_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ConversationRecordDetailResponse:
    detail = service.get_record_detail(db, record_id, user.id)
    record = detail.record
    return ConversationRecordDetailResponse(
        id=record.id,
        person_id=record.person_id,
        created_at=record.created_at,
        theme=ThemeRef(id=detail.theme.id, name=detail.theme.name),
        selected_item=SelectedItemRef(id=detail.item.id, name=detail.item.name),
        conversation_note=record.conversation_note,
        person_words=_to_entries(detail.person_words),
        family_insights=_to_entries(detail.family_insights),
        conversation_suggestion=ConversationSuggestion(
            opening_phrase=record.opening_phrase,
            follow_up_phrases=record.follow_up_phrases,
        ),
    )


@router.post(
    "/conversation-records/{record_id}/invalidate",
    response_model=ConversationRecordInvalidateResponse,
)
def invalidate_conversation_record(
    record_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ConversationRecordInvalidateResponse:
    record = service.invalidate_record(db, record_id, user.id)
    db.commit()
    return ConversationRecordInvalidateResponse(
        id=record.id, invalidated_at=record.invalidated_at
    )
