"""会話提案AI・会話整理AI専用のStructured Output Schema(directory-structure 4.1)。

API向けSchema(app/schemas/)・DBモデル(app/db/models.py)とは責務を分離する。
"""

from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

# API設計4.8・12.1: AI出力の1フレーズあたりの文字数上限
_MAX_PHRASE_LENGTH = 200


def _reject_blank(value: str) -> str:
    # 空文字・空白のみは、実際に口に出せる会話提案として成立しないため、
    # 必須項目欠落と同様に扱う(呼び出し側でLLMResponseError/502になる)
    if not value.strip():
        raise ValueError("空文字・空白のみは許可されません。")
    return value


Phrase = Annotated[
    str,
    Field(min_length=1, max_length=_MAX_PHRASE_LENGTH),
    AfterValidator(_reject_blank),
]


class ProposalResponse(BaseModel):
    """会話提案AIの出力のうち、業務処理へ渡す情報(API設計10.1)。

    opening_phrase・follow_up_phrasesのみを含む。
    """

    opening_phrase: Phrase
    follow_up_phrases: list[Phrase] = Field(default_factory=list)


class ProposalGeneration(BaseModel):
    """会話提案AIのStructured Output全体(PoC採用Schema・Issue #63補足)。

    trigger_handling・past_words_handlingは、PoCで検証を重ねた生成構成を
    維持するためLLM内部のSchemaに残すが、業務処理・公開APIレスポンス・DB
    保存には使用しない(呼び出し側はProposalResponseへ変換してから使う)。
    conversation_directionはPoC評価用の情報で、業務処理では使用しない。
    """

    conversation_direction: str
    opening_phrase: Phrase
    follow_up_phrases: list[Phrase] = Field(default_factory=list)
    trigger_handling: Literal["direct", "contextual", "unused"] | None
    past_words_handling: Literal["reconfirmation", "unused"] | None

    def to_proposal_response(self) -> ProposalResponse:
        """業務処理へ渡す情報(opening_phrase・follow_up_phrasesのみ)を取り出す。"""
        return ProposalResponse(
            opening_phrase=self.opening_phrase,
            follow_up_phrases=list(self.follow_up_phrases),
        )


# API設計4.8・12.2: 整理候補1件あたりの文字数上限
_MAX_CANDIDATE_TEXT_LENGTH = 300

CandidateText = Annotated[
    str,
    Field(min_length=1, max_length=_MAX_CANDIDATE_TEXT_LENGTH),
    AfterValidator(_reject_blank),
]


class OrganizationCandidate(BaseModel):
    """会話整理AIが出力する候補1件(API設計12.2・PoC採用Schema)。"""

    text: CandidateText
    category: Literal["person_words", "family_insight", "uncertain"]
    source_type: Literal["direct_quote", "reported_speech"] | None


class OrganizationGeneration(BaseModel):
    """会話整理AIのStructured Output全体(API設計12.2・PoC採用Schema)。"""

    candidates: list[OrganizationCandidate]
