from fastapi import APIRouter

from app.api import (
    acp_masters,
    conversation_completion,
    conversation_organization,
    conversation_proposal,
    conversation_records,
    conversation_sessions,
    me,
    past_words,
    payments,
    persons,
)

# 業務APIの共通Base Path(API設計2.3)
API_PREFIX = "/api/v1"

api_router = APIRouter(prefix=API_PREFIX)
api_router.include_router(me.router)
api_router.include_router(payments.router)
api_router.include_router(persons.router)
api_router.include_router(acp_masters.router)
api_router.include_router(past_words.router)
api_router.include_router(conversation_proposal.router)
api_router.include_router(conversation_sessions.router)
api_router.include_router(conversation_organization.router)
api_router.include_router(conversation_records.router)
api_router.include_router(conversation_completion.router)
