"""app.services.ai.suggestion のテスト(Issue #63)。

実際のOpenRouterは呼び出さず、app.clients.openrouter.build_client・
call_structured をモックする。
"""

from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError

from app.clients.openrouter import LLMResponseError
from app.db.models import AcpItem, AcpTheme
from app.services.ai.schemas import ProposalGeneration
from app.services.ai.suggestion import (
    _build_user_message,
    _load_system_prompt,
    generate_proposal,
)

THEME = AcpTheme(
    id=1, code="theme_1", name="大切にしていること・自分らしさ", sort_order=1
)
ITEM = AcpItem(
    id=1,
    theme_id=1,
    code="item_1",
    name="大切にしている時間や過ごし方",
    item_type="subtopic",
    sort_order=1,
)
STEP_ITEM = AcpItem(
    id=2,
    theme_id=6,
    code="item_2",
    name="自分が話せないとき、どのように考えてほしいか",
    item_type="step",
    sort_order=3,
)

_GENERATION = ProposalGeneration(
    conversation_direction="架空の方向性",
    opening_phrase="架空の話しかけ方",
    follow_up_phrases=["架空の次の一歩"],
    trigger_handling=None,
    past_words_handling=None,
)


class TestLoadSystemPrompt:
    def test_loads_non_empty_prompt(self) -> None:
        _load_system_prompt.cache_clear()

        prompt = _load_system_prompt()

        assert "会話提案AI" in prompt
        assert len(prompt) > 1000


class TestBuildUserMessage:
    def test_includes_theme_and_item_names(self) -> None:
        message = _build_user_message(
            theme=THEME, item=ITEM, trigger=None, past_record_text=None
        )

        assert f"theme: {THEME.name}" in message
        assert f"selected_item: {ITEM.name}" in message

    def test_missing_trigger_and_past_words_are_labeled(self) -> None:
        message = _build_user_message(
            theme=THEME, item=ITEM, trigger=None, past_record_text=None
        )

        assert "trigger: 入力なし" in message
        assert "past_words: 入力なし" in message

    def test_trigger_and_past_words_are_included_when_present(self) -> None:
        message = _build_user_message(
            theme=THEME,
            item=ITEM,
            trigger="架空のきっかけ",
            past_record_text="架空の大切なことば",
        )

        assert "trigger: 架空のきっかけ" in message
        assert "past_words: 架空の大切なことば" in message

    def test_step_item_gets_step_prefix(self) -> None:
        # PoC採用時のtest_cases.jsonと同じ形式(例:"STEP3｜〜")にそろえる
        message = _build_user_message(
            theme=THEME, item=STEP_ITEM, trigger=None, past_record_text=None
        )

        assert f"selected_item: STEP3｜{STEP_ITEM.name}" in message

    def test_subtopic_item_has_no_step_prefix(self) -> None:
        message = _build_user_message(
            theme=THEME, item=ITEM, trigger=None, past_record_text=None
        )

        assert f"selected_item: {ITEM.name}" in message
        assert "STEP" not in message


class TestGenerateProposal:
    def test_calls_openrouter_and_returns_public_fields_only(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        fake_client = MagicMock()
        monkeypatch.setattr(
            "app.services.ai.suggestion.build_client",
            lambda: (fake_client, "openai/gpt-5-nano"),
        )
        call_structured_mock = MagicMock(return_value=_GENERATION)
        monkeypatch.setattr(
            "app.services.ai.suggestion.call_structured", call_structured_mock
        )

        result = generate_proposal(
            item=ITEM, theme=THEME, trigger=None, past_record_text=None
        )

        # 業務処理へ渡すのはopening_phrase・follow_up_phrasesのみ
        # (conversation_direction・trigger_handling・past_words_handlingは渡さない)
        assert result.opening_phrase == _GENERATION.opening_phrase
        assert result.follow_up_phrases == _GENERATION.follow_up_phrases
        assert not hasattr(result, "conversation_direction")
        assert not hasattr(result, "trigger_handling")

    def test_calls_call_structured_with_proposal_generation_schema(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        fake_client = MagicMock()
        monkeypatch.setattr(
            "app.services.ai.suggestion.build_client",
            lambda: (fake_client, "openai/gpt-5-nano"),
        )
        call_structured_mock = MagicMock(return_value=_GENERATION)
        monkeypatch.setattr(
            "app.services.ai.suggestion.call_structured", call_structured_mock
        )

        generate_proposal(item=ITEM, theme=THEME, trigger=None, past_record_text=None)

        _, kwargs = call_structured_mock.call_args
        assert kwargs["response_model"] is ProposalGeneration
        assert kwargs["system_prompt"] == _load_system_prompt()

    def test_propagates_llm_errors(self, monkeypatch: pytest.MonkeyPatch) -> None:
        fake_client = MagicMock()
        monkeypatch.setattr(
            "app.services.ai.suggestion.build_client",
            lambda: (fake_client, "openai/gpt-5-nano"),
        )

        def _raise(*args: object, **kwargs: object) -> None:
            raise LLMResponseError("boom")

        monkeypatch.setattr("app.services.ai.suggestion.call_structured", _raise)

        with pytest.raises(LLMResponseError):
            generate_proposal(
                item=ITEM, theme=THEME, trigger=None, past_record_text=None
            )

    def test_does_not_log_prompt_or_response(
        self, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
    ) -> None:
        secret_response = "secret-opening-phrase-must-not-leak"
        generation = ProposalGeneration(
            conversation_direction="dir",
            opening_phrase=secret_response,
            follow_up_phrases=[],
            trigger_handling=None,
            past_words_handling=None,
        )
        fake_client = MagicMock()
        monkeypatch.setattr(
            "app.services.ai.suggestion.build_client",
            lambda: (fake_client, "openai/gpt-5-nano"),
        )
        monkeypatch.setattr(
            "app.services.ai.suggestion.call_structured",
            MagicMock(return_value=generation),
        )

        with caplog.at_level("DEBUG", logger="app.services.ai.suggestion"):
            generate_proposal(
                item=ITEM, theme=THEME, trigger=None, past_record_text=None
            )

        assert secret_response not in caplog.text


class TestPhraseValidation:
    @pytest.mark.parametrize("blank_value", ["", "   "])
    def test_blank_opening_phrase_is_rejected(self, blank_value: str) -> None:
        with pytest.raises(ValidationError):
            ProposalGeneration(
                conversation_direction="架空の方向性",
                opening_phrase=blank_value,
                follow_up_phrases=[],
                trigger_handling=None,
                past_words_handling=None,
            )

    @pytest.mark.parametrize("blank_value", ["", "   "])
    def test_blank_follow_up_phrase_is_rejected(self, blank_value: str) -> None:
        with pytest.raises(ValidationError):
            ProposalGeneration(
                conversation_direction="架空の方向性",
                opening_phrase="架空の話しかけ方",
                follow_up_phrases=[blank_value],
                trigger_handling=None,
                past_words_handling=None,
            )
