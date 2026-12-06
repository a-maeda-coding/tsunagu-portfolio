"""途中会話の正式保存のAPI Response。

API設計10.7節に対応する。Request Bodyは使用しない。
"""

import uuid
from datetime import datetime

from pydantic import BaseModel


class ConversationCompleteResponse(BaseModel):
    """POST /conversation-sessions/{session_id}/complete のResponse。

    新規に保存した場合(201)も、保存済みの記録を返す場合(200)も同じ形式。
    """

    record_id: uuid.UUID
    created_at: datetime
