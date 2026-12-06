"""本人プロフィール(persons)のAPI Request／Response。

API設計7.2〜7.5節に対応する。
"""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class PersonSummary(BaseModel):
    """本人一覧の1件分(API設計7.3節)。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    display_name: str
    relationship: str


class PersonListResponse(BaseModel):
    """GET /persons のResponse。"""

    persons: list[PersonSummary]


class PersonDetail(BaseModel):
    """本人プロフィールの詳細(API設計7.2・7.4・7.5節)。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    display_name: str
    relationship: str
    created_at: datetime
    updated_at: datetime


class PersonCreateRequest(BaseModel):
    """POST /persons のRequest。"""

    model_config = ConfigDict(extra="forbid")

    display_name: str
    relationship: str


class PersonUpdateRequest(BaseModel):
    """PATCH /persons/{person_id} のRequest。

    display_name・relationshipはどちらも省略可能(PATCHのため)。
    少なくとも1項目が必要、という検証はService層で行う。
    """

    model_config = ConfigDict(extra="forbid")

    display_name: str | None = None
    relationship: str | None = None
