"""会話整理AIの入力組み立て・実行(directory-structure 4.1)。

PoCで採用されたSystem Prompt(prompts/organization.md)・Structured Output
Schema(OrganizationGeneration)を使い、app.clients.openrouter.call_structured
でOpenRouterを呼び出す。

採用品はDiscussion #9のPoC完了承認に従う(openai/gpt-5-nano＋再検証済みの
docs/poc/conversation-organization/system-prompt.md(e916e20))。
prompts/organization.mdは、そのsystem-prompt.mdを変更せずにコピーしたもの
(directory-structure 4.1によりPoC資料自体は実行時の参照元にしない)。

OpenRouterへ送る情報は、テーマ・選択した小項目／STEP・conversation_noteに
限定する(API設計12.2)。過去の「大切なことば」・trigger・本人プロフィールは
渡さない。
"""

import logging
from functools import lru_cache
from pathlib import Path

from app.clients.openrouter import build_client, call_structured
from app.db.models import AcpItem, AcpTheme
from app.services.ai.schemas import OrganizationCandidate, OrganizationGeneration

logger = logging.getLogger("app.services.ai.organization")

_PROMPT_PATH = Path(__file__).parent / "prompts" / "organization.md"
_SCHEMA_NAME = "conversation_organization"

# PoCのtest_cases.jsonでは、テーマ名に「① 」のような番号を付けて入力していた
_THEME_NUMBERS = "①②③④⑤⑥⑦⑧⑨⑩"


@lru_cache
def _load_system_prompt() -> str:
    return _PROMPT_PATH.read_text(encoding="utf-8")


def _format_theme(theme: AcpTheme) -> str:
    # PoC採用時の入力形式(例:"④ これからの暮らし・過ごし方")にそろえる。
    # sort_orderはテーマ番号と一致する(DB設計6.8)
    if 1 <= theme.sort_order <= len(_THEME_NUMBERS):
        return f"{_THEME_NUMBERS[theme.sort_order - 1]} {theme.name}"
    return theme.name


def _format_selected_item(item: AcpItem) -> str:
    # PoC採用時の入力形式(例:"STEP1｜「もしものとき」について考えた経験")に
    # そろえる。会話提案AI(suggestion.py)と同じ扱い
    if item.item_type == "step":
        return f"STEP{item.sort_order}｜{item.name}"
    return item.name


def _build_user_message(
    *, theme: AcpTheme, item: AcpItem, conversation_note: str
) -> str:
    # PoC採用時のbuild_user_message(docs/poc/conversation-organization/run.py)
    # と同じ形式
    return (
        f"theme: {_format_theme(theme)}\n"
        f"selected_item: {_format_selected_item(item)}\n"
        f"conversation_note: {conversation_note}\n"
    )


def normalize_source_type(candidate: OrganizationCandidate) -> OrganizationCandidate:
    """person_words以外のsource_typeをnullに補正する(Discussion #9の確定事項)。

    source_typeは本人の発言についてだけ意味を持つため、family_insight・uncertainに
    direct_quote／reported_speechが付いていた場合はnullにする。
    Backendが補正するのはこの組み合わせだけで、categoryや本文の判断は
    System Prompt側で制御する(必須項目欠落・許可値違反等の構造不正は補正しない)。
    """
    if candidate.category == "person_words" or candidate.source_type is None:
        return candidate
    return candidate.model_copy(update={"source_type": None})


def generate_organization(
    *, theme: AcpTheme, item: AcpItem, conversation_note: str
) -> list[OrganizationCandidate]:
    """会話整理AIを実行し、source_type補正後の候補一覧を返す(0件も正常)。

    OpenRouterへの接続・応答に関する失敗は、
    app.clients.openrouter.LLMConnectionError/LLMResponseError/LLMConfigError
    のいずれかとして呼び出し側へ伝播する(このモジュールでは変換しない)。
    Prompt本文・応答本文・振り返り原文はログに出さない(ログ設計7章)。
    """
    client, model = build_client()
    generation = call_structured(
        client,
        model,
        system_prompt=_load_system_prompt(),
        user_message=_build_user_message(
            theme=theme, item=item, conversation_note=conversation_note
        ),
        response_model=OrganizationGeneration,
        schema_name=_SCHEMA_NAME,
    )
    logger.info(
        "organization generation succeeded candidates=%d",
        len(generation.candidates),
    )
    return [normalize_source_type(candidate) for candidate in generation.candidates]
