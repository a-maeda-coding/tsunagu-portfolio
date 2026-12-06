"""過去の「大切なことば」のAPI Response。

API設計9.1節に対応する。
"""

import uuid
from datetime import datetime

from pydantic import BaseModel


class PastWord(BaseModel):
    """過去の「大切なことば」候補1件(API設計9.1節)。

    idはacp_records.id、recorded_atは親のconversation_records.created_at(DB設計15.1節)。
    """

    id: uuid.UUID
    text: str
    recorded_at: datetime


class PastWordsResponse(BaseModel):
    """GET /persons/{person_id}/past-words のResponse。"""

    past_words: list[PastWord]
