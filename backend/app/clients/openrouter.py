"""OpenRouter共通クライアント(Issue #47)。

会話提案AI・会話整理AIから共通で使う、OpenRouter(OpenAI互換API)への
Structured Output呼び出しをまとめる。1回の呼び出しにつきproviderへの
リクエストは1回のみとし、自動再試行は行わない(API設計14章)。

呼び出し側は、送出された例外を各APIのerror.code
(`AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED`)へ変換して
`AppError`を送出する(API設計4.3)。このモジュール自身はどちらのcodeを
使うか判断しない。

- LLMConfigError     : API Key・モデル名の未設定等、Backend側の設定不備。500相当
- LLMConnectionError : 接続失敗・timeout・providerの一時的な利用制限(429・5xx)等。
  503相当
- LLMResponseError   : Structured Output/Schema不適合等、結果を利用できない応答。
  502相当

Prompt全文・LLM応答本文・API Keyはログに出さない(ログ設計7章)。
"""

import copy
import logging
import os
from typing import Any, TypeVar

from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    OpenAI,
    OpenAIError,
    PermissionDeniedError,
)
from pydantic import BaseModel, ValidationError

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_TIMEOUT_SECONDS = 30.0
# providerへの呼び出しは1リクエストにつき1回のみ。SDK側の自動再試行はしない
MAX_RETRIES = 0
# 会話提案AI・会話整理AIで共通のprovider条件(Issue #127、セキュリティ設計8.2)。
# - data_collection: 学習等で入力を収集するproviderを使わない
# - zdr: 入力を保持しない(Zero Data Retention)endpointだけを使う
# - require_parameters: strictなjson_schemaに対応しないendpointを使わない
# 条件を満たすendpointがなければOpenRouterは404を返す。条件を緩めて再送しない
PROVIDER_PREFERENCES: dict[str, Any] = {
    "data_collection": "deny",
    "zdr": True,
    "require_parameters": True,
}

# OpenAI/OpenRouterのStrict Structured Outputsが解釈しない制約キーワード。
# 含めると400になる場合があるため、送信するSchemaからは取り除く。
# 文字数上限自体は、response_model.model_validate_json()側で検証する
_UNSUPPORTED_STRICT_KEYWORDS = frozenset(
    {
        "minLength",
        "maxLength",
        "pattern",
        "minimum",
        "maximum",
        "exclusiveMinimum",
        "exclusiveMaximum",
        "multipleOf",
    }
)

logger = logging.getLogger("app.clients.openrouter")

ResponseModel = TypeVar("ResponseModel", bound=BaseModel)


class LLMConfigError(Exception):
    """API Key・モデル名の未設定等、Backend側の設定不備。呼び出し側は500として扱う。"""


class LLMConnectionError(Exception):
    """接続失敗・timeout・providerの一時的な利用制限等。呼び出し側は503として扱う。"""


class LLMResponseError(Exception):
    """Structured Output/Schema不適合・応答本文なし等、結果を利用できない応答。

    呼び出し側は502として扱う。
    """


def _load_timeout_seconds() -> float:
    raw = os.environ.get("OPENROUTER_TIMEOUT_SECONDS", "").strip()
    if not raw:
        return DEFAULT_TIMEOUT_SECONDS
    try:
        value = float(raw)
    except ValueError as exc:
        raise LLMConfigError(
            "OPENROUTER_TIMEOUT_SECONDS は数値で指定してください。"
        ) from exc
    if value <= 0:
        raise LLMConfigError("OPENROUTER_TIMEOUT_SECONDS は正の数で指定してください。")
    return value


def _to_strict_json_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """PydanticのJSON SchemaをStrict Structured Outputs向けに整える。

    OpenAI/OpenRouterのstrictモードは、objectすべてに
    `additionalProperties: false` と、properties全項目の`required`化を
    要求する(未設定だと400になる)。Pydanticの既定出力はどちらも
    満たさないため、ここで再帰的に補う($defs・ネストしたモデルを含む)。

    また、`minLength`/`maxLength`等の制約キーワードはstrictモードが
    解釈せず、含めると400になる場合があるため取り除く。文字数上限は、
    受け取った応答を`response_model.model_validate_json()`で検証する
    際に適用される(超過時はLLMResponseErrorになる)。
    """
    schema = copy.deepcopy(schema)

    def _walk(node: Any) -> None:
        if isinstance(node, dict):
            for keyword in _UNSUPPORTED_STRICT_KEYWORDS:
                node.pop(keyword, None)
            properties = node.get("properties")
            if isinstance(properties, dict):
                node["additionalProperties"] = False
                node["required"] = list(properties.keys())
            for value in node.values():
                _walk(value)
        elif isinstance(node, list):
            for item in node:
                _walk(item)

    _walk(schema)
    return schema


def build_client() -> tuple[OpenAI, str]:
    """環境変数からOpenRouter用クライアントとモデル名を組み立てる。

    呼び出しのたびに生成する(FastAPIのDependencyとして使う想定)。
    """
    api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    model = os.environ.get("OPENROUTER_MODEL", "").strip()
    if not api_key or not model:
        raise LLMConfigError(
            "OPENROUTER_API_KEY・OPENROUTER_MODEL が設定されていません。"
        )
    client = OpenAI(
        api_key=api_key,
        base_url=OPENROUTER_BASE_URL,
        max_retries=MAX_RETRIES,
        timeout=_load_timeout_seconds(),
    )
    return client, model


def call_structured(
    client: OpenAI,
    model: str,
    *,
    system_prompt: str,
    user_message: str,
    response_model: type[ResponseModel],
    schema_name: str,
) -> ResponseModel:
    """OpenRouterへ1回だけ問い合わせ、Structured Outputを`response_model`で検証する。

    Args:
        client: `build_client()`で組み立てたクライアント。
        model: 使用するモデル名。
        system_prompt: 各AIのSystem Prompt(呼び出し側が用意する)。
        user_message: 各AIのUser Message(呼び出し側が用意する)。
        response_model: 期待する応答のPydantic Schema。
        schema_name: Structured Outputへ渡すSchema名(英数字)。

    Raises:
        LLMConnectionError: 接続失敗・timeout・providerの一時的な利用制限等。
        LLMResponseError: 応答本文なし・Schema不適合等、結果を利用できない場合。
    """
    try:
        completion = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            response_format={
                "type": "json_schema",
                "json_schema": {
                    "name": schema_name,
                    "schema": _to_strict_json_schema(
                        response_model.model_json_schema()
                    ),
                    "strict": True,
                },
            },
            # OpenAI SDKの引数にないOpenRouter固有の項目は、extra_bodyで送る
            extra_body={"provider": copy.deepcopy(PROVIDER_PREFERENCES)},
        )
    except (AuthenticationError, PermissionDeniedError) as exc:
        # API Keyの不備はBackend側の設定不備として扱う(providerの一時的な問題ではない)
        logger.error("openrouter authentication failed status=%s", exc.status_code)
        raise LLMConfigError("OpenRouterへの認証に失敗しました。") from exc
    except (APIConnectionError, APITimeoutError) as exc:
        logger.warning("openrouter connection failed type=%s", type(exc).__name__)
        raise LLMConnectionError("OpenRouterへの接続に失敗しました。") from exc
    except APIStatusError as exc:
        # 429・5xxはproviderの一時的な制限として扱う(API設計4.3)。
        # 429以外の4xxも、外部LLMからのエラー応答として502として扱う(API設計4.3)。
        # provider条件を満たすendpointがない場合の404もここに含む
        if exc.status_code == 429 or exc.status_code >= 500:
            logger.warning("openrouter temporary error status=%s", exc.status_code)
            raise LLMConnectionError("OpenRouterが一時的に利用できません。") from exc
        logger.warning("openrouter request rejected status=%s", exc.status_code)
        raise LLMResponseError("OpenRouterへのRequestが拒否されました。") from exc
    except OpenAIError as exc:
        # 上記以外のSDK例外(接続情報の誤り等)はBackend側の想定外として扱う
        logger.error("openrouter sdk error type=%s", type(exc).__name__)
        raise LLMConfigError("OpenRouter SDKの呼び出しに失敗しました。") from exc

    choice = completion.choices[0] if completion.choices else None
    content = choice.message.content if choice and choice.message else None
    if not content:
        finish_reason = getattr(choice, "finish_reason", None)
        logger.warning("openrouter empty content finish_reason=%s", finish_reason)
        raise LLMResponseError("OpenRouterから応答本文を取得できませんでした。")

    try:
        return response_model.model_validate_json(content)
    except ValidationError as exc:
        # pydantic v2は、JSONとして解釈できない場合もValidationError(type=json_invalid)
        # として送出する。専用のJSONDecodeErrorは発生しない
        error_types = {error["type"] for error in exc.errors()}
        if error_types == {"json_invalid"}:
            logger.warning("openrouter response is not valid json")
            raise LLMResponseError(
                "OpenRouterの応答をJSONとして解釈できませんでした。"
            ) from exc
        logger.warning(
            "openrouter schema validation failed errors=%d", len(exc.errors())
        )
        raise LLMResponseError(
            "OpenRouterの応答が期待するSchemaと一致しませんでした。"
        ) from exc
