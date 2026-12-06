"""途中会話(conversation_sessions)のAPI Request／Response。

API設計10.1〜10.4・10.6節に対応する。
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ConversationSessionCreateRequest(BaseModel):
    """POST /persons/{person_id}/conversation-sessions のRequest(API設計10.1)。"""

    selected_item_id: int
    trigger: str | None = Field(default=None, max_length=200)
    selected_past_record_id: uuid.UUID | None = None

    @field_validator("trigger", mode="before")
    @classmethod
    def _normalize_trigger(cls, value: object) -> object:
        # 省略・null・空文字・空白のみは、いずれも「今回のきっかけなし」として
        # nullへ正規化する(API設計4.5)。max_length検証より先に正規化するため、
        # mode="before"にする(空白のみ201文字以上が422になってしまうのを防ぐ)
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return value


class ConversationSessionResponse(BaseModel):
    """POST /persons/{person_id}/conversation-sessions のResponse(API設計10.1)。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    person_id: uuid.UUID
    selected_item_id: int
    opening_phrase: str
    follow_up_phrases: list[str]
    current_stage: str


class SessionDetail(BaseModel):
    """途中会話の本文(API設計10.2節)。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    person_id: uuid.UUID
    selected_item_id: int
    opening_phrase: str
    follow_up_phrases: list
    conversation_note: str | None
    draft_candidates: list | None
    current_stage: str
    created_at: datetime
    updated_at: datetime


class SessionGetResponse(BaseModel):
    """GET /persons/{person_id}/conversation-session のResponse。"""

    session: SessionDetail | None


class SessionSummaryResponse(BaseModel):
    """UI-005向けの本文を含まない途中会話summary(API設計17.2.3節)。"""

    has_session: bool
    session_id: uuid.UUID | None
    current_stage: str | None
    updated_at: datetime | None
    recording_access: Literal["allowed", "select_free_person", "family_plan_required"]


class StageUpdateRequest(BaseModel):
    """PATCH /conversation-sessions/{session_id}/stage のRequest。"""

    model_config = ConfigDict(extra="forbid")

    current_stage: str


class StageUpdateResponse(BaseModel):
    """PATCH /conversation-sessions/{session_id}/stage のResponse。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    current_stage: str
    updated_at: datetime


class ReflectionUpdateRequest(BaseModel):
    """PATCH /conversation-sessions/{session_id}/reflection のRequest。

    conversation_noteは必須(キー自体の省略は422)。null・空文字・空白のみは許可する。
    """

    model_config = ConfigDict(extra="forbid")

    conversation_note: str | None


class ReflectionUpdateResponse(BaseModel):
    """PATCH /conversation-sessions/{session_id}/reflection のResponse。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_note: str | None
    current_stage: str


class DraftCandidate(BaseModel):
    """整理候補1件(API設計10.6節)。sort_orderはここに含めない(Frontendから送信しない)。"""

    draft_id: str
    text: str
    category: str
    include_in_record: bool


class DraftUpdateRequest(BaseModel):
    """PATCH /conversation-sessions/{session_id}/draft のRequest。

    draft_candidatesは必須(空配列は許可)。
    """

    model_config = ConfigDict(extra="forbid")

    draft_candidates: list[DraftCandidate]


class DraftUpdateResponse(BaseModel):
    """PATCH /conversation-sessions/{session_id}/draft のResponse。"""

    draft_candidates: list[DraftCandidate]
    current_stage: str
