"""正式な会話記録(conversation_records)のAPI Response。

API設計11.1〜11.3節に対応する。
"""

import uuid
from datetime import datetime

from pydantic import BaseModel


class ThemeRef(BaseModel):
    """記録に紐づくテーマ(acp_themes)。"""

    id: int
    name: str


class SelectedItemRef(BaseModel):
    """記録に紐づく選択項目(acp_items)。"""

    id: int
    name: str


class ConversationRecordSummary(BaseModel):
    """記録一覧の1件(API設計11.1節)。一覧画面に必要な最小データだけを返す。

    has_reflection_onlyは、その会話に紐づくacp_recordsが1件もないことを表す。
    「大切なことばが存在するか」ではない。
    """

    id: uuid.UUID
    created_at: datetime
    theme: ThemeRef
    selected_item: SelectedItemRef
    person_words: list[str]
    has_reflection_only: bool


class ConversationRecordListResponse(BaseModel):
    """GET /persons/{person_id}/conversation-records のResponse。"""

    records: list[ConversationRecordSummary]


class AcpRecordEntry(BaseModel):
    """記録詳細の「大切なことば」「家族の気づき」1件(API設計11.2節)。"""

    id: uuid.UUID
    text: str
    sort_order: int


class ConversationSuggestion(BaseModel):
    """正式保存時にAIが家族へ提示した会話提案(API設計11.2節)。

    家族が実際に本人へ質問した内容ではない。
    """

    opening_phrase: str
    follow_up_phrases: list[str]


class ConversationRecordDetailResponse(BaseModel):
    """GET /conversation-records/{record_id} のResponse。"""

    id: uuid.UUID
    # どの本人の記録か。Frontendが選択中の本人との一致を確認するために返す
    person_id: uuid.UUID
    created_at: datetime
    theme: ThemeRef
    selected_item: SelectedItemRef
    conversation_note: str
    person_words: list[AcpRecordEntry]
    family_insights: list[AcpRecordEntry]
    conversation_suggestion: ConversationSuggestion


class ConversationRecordInvalidateResponse(BaseModel):
    """POST /conversation-records/{record_id}/invalidate のResponse(API設計11.3節)。"""

    id: uuid.UUID
    invalidated_at: datetime
