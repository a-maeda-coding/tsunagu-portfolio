"""会話提案AIの入力組み立て・実行(directory-structure 4.1)。

PoCで採用されたSystem Prompt(prompts/suggestion.md)・Structured Output
Schema(ProposalGeneration)を使い、app.clients.openrouter.call_structured
でOpenRouterを呼び出す。

採用品の対象コミット・使用モデルはDiscussion #8の最終採用判断に従う
(prompts/suggestion.mdは、docs/poc/conversation-suggestion/system-prompt.md
の採用時点の内容をベースにしたもの。directory-structure 4.1により
PoC資料自体は実行時の参照元にしない)。CASE14(⑥STEP3)の品質改善による
調整あり。詳細はdocs/poc/conversation-suggestion/production-verification.md
7章を参照。

OpenRouterへ送る情報は、テーマ・選択した小項目／STEP・任意のtrigger・
任意選択した過去の「大切なことば」1件に限定する(セキュリティ設計6.3・
API設計12.1)。本人プロフィール(呼び名・続柄等)は渡さない。
"""

import logging
from functools import lru_cache
from pathlib import Path

from app.clients.openrouter import build_client, call_structured
from app.db.models import AcpItem, AcpTheme
from app.services.ai.schemas import ProposalGeneration, ProposalResponse

logger = logging.getLogger("app.services.ai.suggestion")

_PROMPT_PATH = Path(__file__).parent / "prompts" / "suggestion.md"
_SCHEMA_NAME = "conversation_suggestion"


@lru_cache
def _load_system_prompt() -> str:
    return _PROMPT_PATH.read_text(encoding="utf-8")


def _format_selected_item(item: AcpItem) -> str:
    # PoC採用時のtest_cases.jsonは、STEP項目に「STEP1｜」のような接頭辞を
    # 付けて入力していた(例:"STEP1｜「もしものとき」について考えた経験")。
    # DB上のacp_items.nameにはこの接頭辞がないため、ここで補い、PoCで検証した
    # 入力形式にそろえる(item_type="step"の場合のみ。sort_orderはテーマ内の
    # STEP番号と一致する)
    if item.item_type == "step":
        return f"STEP{item.sort_order}｜{item.name}"
    return item.name


def _build_user_message(
    *,
    theme: AcpTheme,
    item: AcpItem,
    trigger: str | None,
    past_record_text: str | None,
) -> str:
    # PoC採用時のbuild_user_message(docs/poc/conversation-suggestion/run.py)
    # と同じ形式。入力なしは明示する
    return (
        f"theme: {theme.name}\n"
        f"selected_item: {_format_selected_item(item)}\n"
        f"trigger: {trigger or '入力なし'}\n"
        f"past_words: {past_record_text or '入力なし'}\n"
    )


def generate_proposal(
    *,
    item: AcpItem,
    theme: AcpTheme,
    trigger: str | None,
    past_record_text: str | None,
) -> ProposalResponse:
    """会話提案AIを実行し、業務処理へ渡す情報(opening_phrase・follow_up_phrases)を返す。

    OpenRouterへの接続・応答に関する失敗は、
    app.clients.openrouter.LLMConnectionError/LLMResponseError/LLMConfigError
    のいずれかとして呼び出し側へ伝播する(このモジュールでは変換しない)。
    Prompt本文・応答本文はログに出さない(ログ設計7章)。
    """
    client, model = build_client()
    user_message = _build_user_message(
        theme=theme, item=item, trigger=trigger, past_record_text=past_record_text
    )
    generation = call_structured(
        client,
        model,
        system_prompt=_load_system_prompt(),
        user_message=user_message,
        response_model=ProposalGeneration,
        schema_name=_SCHEMA_NAME,
    )
    logger.info("proposal generation succeeded")
    return generation.to_proposal_response()
