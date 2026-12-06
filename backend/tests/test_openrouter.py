"""app.clients.openrouter のテスト(Issue #47)。

外部LLM(OpenRouter)は呼び出さず、OpenAI SDKのクライアントをモックして、
失敗の分類(LLMConfigError/LLMConnectionError/LLMResponseError)を確認する。
実際のOpenRouterへの疎通確認は `scripts/check_openrouter.py` で行う。
"""

from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import httpx
import pytest
from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    OpenAIError,
    PermissionDeniedError,
    RateLimitError,
)
from pydantic import BaseModel, ConfigDict, Field

from app.clients.openrouter import (
    DEFAULT_TIMEOUT_SECONDS,
    MAX_RETRIES,
    OPENROUTER_BASE_URL,
    PROVIDER_PREFERENCES,
    LLMConfigError,
    LLMConnectionError,
    LLMResponseError,
    _to_strict_json_schema,
    build_client,
    call_structured,
)

_ENV_NAMES = ("OPENROUTER_API_KEY", "OPENROUTER_MODEL", "OPENROUTER_TIMEOUT_SECONDS")
_REQUEST = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")


class DummyResponse(BaseModel):
    opening_phrase: str


def status_error(status_code: int, cls: type[APIStatusError] = APIStatusError) -> Any:
    response = httpx.Response(status_code, request=_REQUEST)
    return cls("provider error", response=response, body=None)


def fake_completion(
    content: str | None, finish_reason: str = "stop"
) -> SimpleNamespace:
    if content is None:
        return SimpleNamespace(choices=[])
    message = SimpleNamespace(content=content)
    choice = SimpleNamespace(message=message, finish_reason=finish_reason)
    return SimpleNamespace(choices=[choice])


def make_client(
    create_result: Any = None, create_error: Exception | None = None
) -> Any:
    client = MagicMock()
    if create_error is not None:
        client.chat.completions.create.side_effect = create_error
    else:
        client.chat.completions.create.return_value = create_result
    return client


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in _ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


class TestBuildClient:
    def test_missing_api_key_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("OPENROUTER_MODEL", "openai/gpt-5-nano")

        with pytest.raises(LLMConfigError, match="OPENROUTER_API_KEY"):
            build_client()

    def test_missing_model_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-dummy")

        with pytest.raises(LLMConfigError, match="OPENROUTER_MODEL"):
            build_client()

    def test_builds_client_with_openrouter_base_url_and_no_retries(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-dummy")
        monkeypatch.setenv("OPENROUTER_MODEL", "openai/gpt-5-nano")

        client, model = build_client()

        assert model == "openai/gpt-5-nano"
        assert str(client.base_url) == f"{OPENROUTER_BASE_URL}/"
        assert client.max_retries == MAX_RETRIES == 0
        assert client.timeout == DEFAULT_TIMEOUT_SECONDS

    def test_custom_timeout_is_used(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-dummy")
        monkeypatch.setenv("OPENROUTER_MODEL", "openai/gpt-5-nano")
        monkeypatch.setenv("OPENROUTER_TIMEOUT_SECONDS", "5")

        client, _ = build_client()

        assert client.timeout == 5.0

    @pytest.mark.parametrize("value", ["not-a-number", "0", "-1"])
    def test_invalid_timeout_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch, value: str
    ) -> None:
        monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-dummy")
        monkeypatch.setenv("OPENROUTER_MODEL", "openai/gpt-5-nano")
        monkeypatch.setenv("OPENROUTER_TIMEOUT_SECONDS", value)

        with pytest.raises(LLMConfigError, match="OPENROUTER_TIMEOUT_SECONDS"):
            build_client()


class TestCallStructured:
    def call(self, client: Any) -> DummyResponse:
        return call_structured(
            client,
            "openai/gpt-5-nano",
            system_prompt="system",
            user_message="user",
            response_model=DummyResponse,
            schema_name="dummy_response",
        )

    def test_valid_structured_output_is_parsed(self) -> None:
        client = make_client(
            create_result=fake_completion('{"opening_phrase": "こんにちは"}')
        )

        result = self.call(client)

        assert result == DummyResponse(opening_phrase="こんにちは")

    @pytest.mark.parametrize(
        "error",
        [
            AuthenticationError(
                "invalid key", response=httpx.Response(401, request=_REQUEST), body=None
            ),
            PermissionDeniedError(
                "forbidden", response=httpx.Response(403, request=_REQUEST), body=None
            ),
        ],
    )
    def test_authentication_errors_are_config_errors(self, error: Exception) -> None:
        client = make_client(create_error=error)

        with pytest.raises(LLMConfigError):
            self.call(client)

    @pytest.mark.parametrize(
        "error",
        [
            APIConnectionError(request=_REQUEST),
            APITimeoutError(request=_REQUEST),
        ],
    )
    def test_connection_errors_are_connection_errors(self, error: Exception) -> None:
        client = make_client(create_error=error)

        with pytest.raises(LLMConnectionError):
            self.call(client)

    @pytest.mark.parametrize("status_code", [429, 500, 503])
    def test_rate_limit_and_server_errors_are_connection_errors(
        self, status_code: int
    ) -> None:
        cls = RateLimitError if status_code == 429 else APIStatusError
        client = make_client(create_error=status_error(status_code, cls))

        with pytest.raises(LLMConnectionError):
            self.call(client)

    def test_other_4xx_is_a_response_error(self) -> None:
        # 429以外の4xxは、外部LLMからのエラー応答として502扱いにする(API設計4.3)
        client = make_client(create_error=status_error(400))

        with pytest.raises(LLMResponseError):
            self.call(client)

    def test_no_endpoint_matching_provider_conditions_is_a_response_error(
        self,
    ) -> None:
        # 条件を満たすendpointがない404は502扱いとし、条件を緩めて再送しない(#127)
        client = make_client(create_error=status_error(404))

        with pytest.raises(LLMResponseError):
            self.call(client)

        assert client.chat.completions.create.call_count == 1
        _, kwargs = client.chat.completions.create.call_args
        assert kwargs["extra_body"]["provider"] == PROVIDER_PREFERENCES

    def test_other_sdk_error_is_a_config_error(self) -> None:
        client = make_client(create_error=OpenAIError("boom"))

        with pytest.raises(LLMConfigError):
            self.call(client)

    def test_empty_choices_is_a_response_error(self) -> None:
        client = make_client(create_result=fake_completion(None))

        with pytest.raises(LLMResponseError, match="応答本文"):
            self.call(client)

    def test_blank_content_is_a_response_error(self) -> None:
        client = make_client(create_result=fake_completion(""))

        with pytest.raises(LLMResponseError, match="応答本文"):
            self.call(client)

    def test_schema_mismatch_is_a_response_error(self) -> None:
        client = make_client(
            create_result=fake_completion('{"unexpected_field": "value"}')
        )

        with pytest.raises(LLMResponseError, match="Schema"):
            self.call(client)

    def test_invalid_json_is_a_response_error(self) -> None:
        client = make_client(create_result=fake_completion("not json"))

        with pytest.raises(LLMResponseError, match="JSON"):
            self.call(client)

    def test_request_is_sent_exactly_once_without_retry(self) -> None:
        # 429を受けても、このモジュール自身は再試行しない(API設計14章)
        client = make_client(create_error=status_error(429, RateLimitError))

        with pytest.raises(LLMConnectionError):
            self.call(client)

        assert client.chat.completions.create.call_count == 1

    def test_sent_schema_is_strict_compatible(self) -> None:
        # strictモード向けに整えたSchemaが、実際にRequestへ渡っていることを確認する
        client = make_client(create_result=fake_completion('{"opening_phrase": "hi"}'))

        self.call(client)

        _, kwargs = client.chat.completions.create.call_args
        sent_schema = kwargs["response_format"]["json_schema"]["schema"]
        assert sent_schema["additionalProperties"] is False
        assert sent_schema["required"] == ["opening_phrase"]

    def test_sends_privacy_provider_conditions(self) -> None:
        # 学習しない・保持しない(ZDR)・Structured Output対応のendpointに限定する(#127)
        client = make_client(create_result=fake_completion('{"opening_phrase": "hi"}'))

        self.call(client)

        _, kwargs = client.chat.completions.create.call_args
        assert kwargs["extra_body"] == {
            "provider": {
                "data_collection": "deny",
                "zdr": True,
                "require_parameters": True,
            }
        }

    def test_prompt_and_response_are_not_logged(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        secret_prompt = "system-prompt-must-not-leak"
        secret_response = "response-body-must-not-leak"
        client = make_client(
            create_result=fake_completion(f'{{"opening_phrase": "{secret_response}"}}')
        )

        with caplog.at_level("DEBUG", logger="app.clients.openrouter"):
            call_structured(
                client,
                "openai/gpt-5-nano",
                system_prompt=secret_prompt,
                user_message="user message body",
                response_model=DummyResponse,
                schema_name="dummy_response",
            )

        assert secret_prompt not in caplog.text
        assert secret_response not in caplog.text


class TestToStrictJsonSchema:
    def test_sets_additional_properties_false_and_required_for_all_properties(
        self,
    ) -> None:
        class Nested(BaseModel):
            detail: str = Field(max_length=10)

        class Model(BaseModel):
            name: str = Field(max_length=5)
            note: str | None = None
            nested: Nested

        schema = _to_strict_json_schema(Model.model_json_schema())

        assert schema["additionalProperties"] is False
        # note はPydanticの既定では未指定時requiredから外れるが、strictモードでは
        # 全項目を必須にし、任意性は型のnullableで表す
        assert set(schema["required"]) == {"name", "note", "nested"}
        nested_schema = schema["$defs"]["Nested"]
        assert nested_schema["additionalProperties"] is False
        assert nested_schema["required"] == ["detail"]

    def test_strips_unsupported_constraint_keywords(self) -> None:
        class Model(BaseModel):
            name: str = Field(max_length=5, min_length=1, pattern=r"^[a-z]+$")
            count: int = Field(ge=0, le=10)

        schema = _to_strict_json_schema(Model.model_json_schema())

        name_schema = schema["properties"]["name"]
        count_schema = schema["properties"]["count"]
        for forbidden in ("maxLength", "minLength", "pattern"):
            assert forbidden not in name_schema
        for forbidden in ("minimum", "maximum"):
            assert forbidden not in count_schema

    def test_original_schema_is_not_mutated(self) -> None:
        class Model(BaseModel):
            model_config = ConfigDict()
            name: str = Field(max_length=5)

        original = Model.model_json_schema()

        _to_strict_json_schema(original)

        assert "maxLength" in original["properties"]["name"]
        assert "additionalProperties" not in original
