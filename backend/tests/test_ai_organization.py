"""app.services.ai.organization のテスト(Issue #64)。

実際のOpenRouterは呼び出さず、app.clients.openrouter.build_client・
call_structured をモックする。データはすべて架空。
"""

import json
from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError

from app.clients.openrouter import LLMResponseError, _to_strict_json_schema
from app.db.models import AcpItem, AcpTheme
from app.services.ai.organization import (
    _build_user_message,
    _load_system_prompt,
    generate_organization,
    normalize_source_type,
)
from app.services.ai.schemas import OrganizationCandidate, OrganizationGeneration

THEME = AcpTheme(id=4, code="theme_4", name="これからの暮らし・過ごし方", sort_order=4)
ITEM = AcpItem(
    id=14,
    theme_id=4,
    code="theme_4_item_3",
    name="過ごす場所で大切にしたいこと",
    item_type="subtopic",
    sort_order=3,
)
STEP_THEME = AcpTheme(
    id=5, code="theme_5", name="重い病気になったときに大切にしたいこと", sort_order=5
)
STEP_ITEM = AcpItem(
    id=16,
    theme_id=5,
    code="theme_5_step_1",
    name="「もしものとき」について考えた経験",
    item_type="step",
    sort_order=1,
)
NOTE = "母は「できれば家で暮らしたいかな」と話していた。"


def _candidate(category: str, source_type: str | None) -> OrganizationCandidate:
    return OrganizationCandidate(
        text="架空の候補", category=category, source_type=source_type
    )


@pytest.fixture
def fake_openrouter(monkeypatch: pytest.MonkeyPatch):
    """build_client・call_structuredを差し替え、call_structuredのモックを返す。"""

    def _install(generation: OrganizationGeneration) -> MagicMock:
        monkeypatch.setattr(
            "app.services.ai.organization.build_client",
            lambda: (MagicMock(), "openai/gpt-5-nano"),
        )
        call_structured_mock = MagicMock(return_value=generation)
        monkeypatch.setattr(
            "app.services.ai.organization.call_structured", call_structured_mock
        )
        return call_structured_mock

    return _install


class TestLoadSystemPrompt:
    def test_loads_adopted_prompt(self) -> None:
        _load_system_prompt.cache_clear()

        prompt = _load_system_prompt()

        assert "会話整理AI" in prompt
        assert "source_type" in prompt


class TestBuildUserMessage:
    def test_uses_poc_input_format(self) -> None:
        message = _build_user_message(theme=THEME, item=ITEM, conversation_note=NOTE)

        assert message == (
            "theme: ④ これからの暮らし・過ごし方\n"
            "selected_item: 過ごす場所で大切にしたいこと\n"
            f"conversation_note: {NOTE}\n"
        )

    def test_step_item_gets_step_prefix(self) -> None:
        message = _build_user_message(
            theme=STEP_THEME, item=STEP_ITEM, conversation_note=NOTE
        )

        assert "theme: ⑤ 重い病気になったときに大切にしたいこと\n" in message
        assert "selected_item: STEP1｜「もしものとき」について考えた経験\n" in message

    def test_does_not_include_trigger_or_past_words(self) -> None:
        message = _build_user_message(theme=THEME, item=ITEM, conversation_note=NOTE)

        assert "trigger" not in message
        assert "past_words" not in message


class TestNormalizeSourceType:
    @pytest.mark.parametrize("category", ["family_insight", "uncertain"])
    @pytest.mark.parametrize("source_type", ["direct_quote", "reported_speech"])
    def test_non_person_words_source_type_is_corrected_to_null(
        self, category: str, source_type: str
    ) -> None:
        result = normalize_source_type(_candidate(category, source_type))

        assert result.source_type is None
        assert result.category == category
        assert result.text == "架空の候補"

    @pytest.mark.parametrize("category", ["family_insight", "uncertain"])
    def test_null_source_type_is_kept(self, category: str) -> None:
        result = normalize_source_type(_candidate(category, None))

        assert result.source_type is None
        assert result.category == category

    @pytest.mark.parametrize("source_type", ["direct_quote", "reported_speech", None])
    def test_person_words_is_not_changed(self, source_type: str | None) -> None:
        candidate = _candidate("person_words", source_type)

        assert normalize_source_type(candidate) == candidate


class TestOrganizationSchema:
    def test_strict_schema_matches_poc_structure(self) -> None:
        # PoC採用時のRESPONSE_SCHEMAと同じ項目・必須・許可値になること
        schema = _to_strict_json_schema(OrganizationGeneration.model_json_schema())
        candidate = schema["$defs"]["OrganizationCandidate"]

        assert schema["required"] == ["candidates"]
        assert schema["additionalProperties"] is False
        assert candidate["required"] == ["text", "category", "source_type"]
        assert candidate["additionalProperties"] is False
        assert candidate["properties"]["category"]["enum"] == [
            "person_words",
            "family_insight",
            "uncertain",
        ]

    def test_accepts_zero_candidates(self) -> None:
        generation = OrganizationGeneration.model_validate_json('{"candidates": []}')

        assert generation.candidates == []

    @pytest.mark.parametrize(
        "candidate",
        [
            # 必須項目欠落
            {"category": "person_words", "source_type": None},
            {"text": "架空", "source_type": None},
            {"text": "架空", "category": "person_words"},
            # 型不正
            {"text": 123, "category": "person_words", "source_type": None},
            # 許可値違反
            {"text": "架空", "category": "other", "source_type": None},
            {"text": "架空", "category": "person_words", "source_type": "quote"},
            # 文字数超過(301文字)
            {"text": "あ" * 301, "category": "person_words", "source_type": None},
            # 空文字・空白のみ
            {"text": "", "category": "person_words", "source_type": None},
            {"text": "   ", "category": "uncertain", "source_type": None},
        ],
    )
    def test_invalid_candidate_is_rejected(self, candidate: dict) -> None:
        # 構造不正は補正せず、出力全体をValidation失敗にする(部分採用しない)
        valid = {"text": "架空", "category": "person_words", "source_type": None}
        payload = json.dumps({"candidates": [valid, candidate]})

        with pytest.raises(ValidationError):
            OrganizationGeneration.model_validate_json(payload)

    def test_text_of_300_characters_is_accepted(self) -> None:
        payload = json.dumps(
            {
                "candidates": [
                    {"text": "あ" * 300, "category": "uncertain", "source_type": None}
                ]
            }
        )

        generation = OrganizationGeneration.model_validate_json(payload)

        assert len(generation.candidates[0].text) == 300


class TestGenerateOrganization:
    def test_returns_candidates_with_corrected_source_type(
        self, fake_openrouter
    ) -> None:
        fake_openrouter(
            OrganizationGeneration(
                candidates=[
                    _candidate("person_words", "direct_quote"),
                    _candidate("family_insight", "reported_speech"),
                    _candidate("uncertain", "direct_quote"),
                ]
            )
        )

        result = generate_organization(theme=THEME, item=ITEM, conversation_note=NOTE)

        assert [(c.category, c.source_type) for c in result] == [
            ("person_words", "direct_quote"),
            ("family_insight", None),
            ("uncertain", None),
        ]

    def test_returns_empty_list_for_zero_candidates(self, fake_openrouter) -> None:
        fake_openrouter(OrganizationGeneration(candidates=[]))

        assert (
            generate_organization(theme=THEME, item=ITEM, conversation_note=NOTE) == []
        )

    def test_calls_call_structured_with_adopted_prompt_and_schema(
        self, fake_openrouter
    ) -> None:
        call_structured_mock = fake_openrouter(OrganizationGeneration(candidates=[]))

        generate_organization(theme=THEME, item=ITEM, conversation_note=NOTE)

        _, kwargs = call_structured_mock.call_args
        assert kwargs["response_model"] is OrganizationGeneration
        assert kwargs["system_prompt"] == _load_system_prompt()
        assert kwargs["user_message"] == _build_user_message(
            theme=THEME, item=ITEM, conversation_note=NOTE
        )

    def test_propagates_llm_errors(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(
            "app.services.ai.organization.build_client",
            lambda: (MagicMock(), "openai/gpt-5-nano"),
        )

        def _raise(*args: object, **kwargs: object) -> None:
            raise LLMResponseError("boom")

        monkeypatch.setattr("app.services.ai.organization.call_structured", _raise)

        with pytest.raises(LLMResponseError):
            generate_organization(theme=THEME, item=ITEM, conversation_note=NOTE)

    def test_does_not_log_note_or_candidates(
        self, fake_openrouter, caplog: pytest.LogCaptureFixture
    ) -> None:
        secret_text = "secret-candidate-text-must-not-leak"
        fake_openrouter(
            OrganizationGeneration(
                candidates=[
                    OrganizationCandidate(
                        text=secret_text, category="person_words", source_type=None
                    )
                ]
            )
        )

        with caplog.at_level("DEBUG", logger="app.services.ai.organization"):
            generate_organization(theme=THEME, item=ITEM, conversation_note=NOTE)

        assert secret_text not in caplog.text
        assert NOTE not in caplog.text
