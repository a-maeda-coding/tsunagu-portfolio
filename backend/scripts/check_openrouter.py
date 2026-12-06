"""OpenRouterへの実際の疎通確認(Issue #47)。

app/clients/openrouter.py の call_structured() を、実際のOpenRouter APIへ
1回だけ問い合わせて確認する。Structured Output(strictモード)の
Schemaが実際に受理され、文字数上限付きの項目を含めて検証できることを確認する。

OPENROUTER_API_KEY・OPENROUTER_MODEL は、環境変数として事前に設定する
(Docker Compose経由で実行する場合はリポジトリのルートの.env、docker run
単体で実行する場合はbackend/.envから--env-fileで渡す。詳細はREADMEの
「OpenRouterのAPI Key」参照)。
応答本文自体は、ログ設計7章に従い出力しない(文字数のみ表示する)。
"""

import sys

from pydantic import BaseModel, Field

from app.clients.openrouter import (
    LLMConfigError,
    LLMConnectionError,
    LLMResponseError,
    build_client,
    call_structured,
)


class _SmokeTestResponse(BaseModel):
    """疎通確認専用の最小限のSchema。実際のAI用Schemaではない。"""

    greeting: str = Field(max_length=50, description="20文字程度の短い挨拶")


def main() -> int:
    try:
        client, model = build_client()
    except LLMConfigError as e:
        print("OpenRouter設定確認に失敗しました(設定不備):", e)
        return 1

    try:
        result = call_structured(
            client,
            model,
            system_prompt="あなたは接続確認用のテストアシスタントです。",
            user_message="「こんにちは」を含む短い挨拶を1つ返してください。",
            response_model=_SmokeTestResponse,
            schema_name="smoke_test_response",
        )
    except LLMConnectionError as e:
        print("OpenRouter接続確認に失敗しました(接続失敗・一時的な制限):", e)
        return 1
    except LLMResponseError as e:
        print("OpenRouter応答確認に失敗しました(Structured Output不適合):", e)
        return 1

    # 応答本文自体はログ・標準出力に出さない(ログ設計7章)。文字数のみ確認する
    print("OpenRouter OK: Structured Output(strict)を受信し、Schema検証に成功しました")
    print(f"  greeting length: {len(result.greeting)} chars (上限50)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
