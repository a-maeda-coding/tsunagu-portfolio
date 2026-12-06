"""会話整理API(POST /conversation-sessions/{session_id}/organize)のRequest／Response。

API設計10.5節に対応する。
"""

from pydantic import BaseModel, ConfigDict

from app.schemas.conversation_sessions import DraftCandidate


class OrganizeRequest(BaseModel):
    """organizeのRequest。

    conversation_noteは必須(キーの省略・nullは422)。空文字・空白のみ・文字数超過は
    業務Service側で422にする(PATCH reflection・正式保存と同じ上限を使うため)。
    """

    model_config = ConfigDict(extra="forbid")

    conversation_note: str


class OrganizeResponse(BaseModel):
    """organizeのResponse(AI整理成功時)。候補0件も正常。"""

    draft_candidates: list[DraftCandidate]
    current_stage: str
