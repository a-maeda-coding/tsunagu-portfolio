import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class UserResponse(BaseModel):
    """GET /me のResponse(API設計7.1)。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    firebase_uid: str


class UserSyncResponse(UserResponse):
    """POST /me/sync のResponse(API設計7.6)。"""

    created_at: datetime
