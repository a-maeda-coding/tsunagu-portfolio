import logging
import re

import pytest

from app.core.config import Settings
from app.core.logging import configure_logging, reset_request_id, set_request_id

SECRET = "dummy-secret-for-test"
USER_TEXT = "架空の本文です"


def configure(app_env: str = "production", log_level: str = "INFO") -> None:
    configure_logging(
        Settings(app_env=app_env, log_level=log_level, cors_allow_origins=())
    )


def test_development_outputs_debug(capsys: pytest.CaptureFixture[str]) -> None:
    configure("development", "DEBUG")

    logging.getLogger("app.test").debug("debug-event")

    assert "debug-event" in capsys.readouterr().out


def test_production_does_not_output_debug(capsys: pytest.CaptureFixture[str]) -> None:
    configure("production", "INFO")

    logging.getLogger("app.test").debug("debug-event")
    logging.getLogger("app.test").info("info-event")

    out = capsys.readouterr().out
    assert "debug-event" not in out
    assert "info-event" in out


def test_log_line_format(capsys: pytest.CaptureFixture[str]) -> None:
    configure()

    logging.getLogger("app.test").info("format-event")

    line = next(
        ln for ln in capsys.readouterr().out.splitlines() if "format-event" in ln
    )
    assert re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+00:00 INFO \[-\] "
        r"app\.test format-event",
        line,
    )


def test_request_id_is_included_only_inside_a_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure()
    logger = logging.getLogger("app.test")

    token = set_request_id("request-id-for-test")
    logger.info("inside-event")
    reset_request_id(token)
    logger.info("outside-event")

    lines = capsys.readouterr().out.splitlines()
    assert "[request-id-for-test]" in next(ln for ln in lines if "inside-event" in ln)
    assert "[-]" in next(ln for ln in lines if "outside-event" in ln)


def test_exception_message_and_traceback_are_not_logged(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure()

    try:
        raise ValueError(f"token={SECRET} text={USER_TEXT}")
    except ValueError:
        logging.getLogger("app.test").error("failed-event", exc_info=True)

    out = capsys.readouterr().out
    assert SECRET not in out
    assert USER_TEXT not in out
    assert "Traceback" not in out
    line = next(ln for ln in out.splitlines() if "failed-event" in ln)
    assert "exception=ValueError" in line


def test_stack_info_is_not_logged(capsys: pytest.CaptureFixture[str]) -> None:
    configure()

    logging.getLogger("app.test").error("stack-event", stack_info=True)

    out = capsys.readouterr().out
    assert "stack-event" in out
    assert "Stack (most recent call last)" not in out
    assert "test_stack_info_is_not_logged" not in out


def test_newlines_in_messages_cannot_forge_log_lines(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure()

    logging.getLogger("app.test").info("first\nFORGED-LINE\r")

    lines = [ln for ln in capsys.readouterr().out.splitlines() if "FORGED-LINE" in ln]
    assert len(lines) == 1
    assert "app.test first" in lines[0]


def test_third_party_debug_and_info_logs_are_not_output(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure("development", "DEBUG")

    logging.getLogger("sqlalchemy.engine").info(f"params {USER_TEXT}")
    logging.getLogger("openai").debug(f"json_data {USER_TEXT}")
    logging.getLogger("httpx").info(f"POST {SECRET}")
    logging.getLogger("some.other.lib").info(f"lib {USER_TEXT}")
    logging.getLogger("some.other.lib").warning("lib-warning")

    out = capsys.readouterr().out
    assert USER_TEXT not in out
    assert SECRET not in out
    assert "lib-warning" in out


def test_uvicorn_access_log_is_disabled_and_error_log_is_unified(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure()

    logging.getLogger("uvicorn.access").info(f"GET /api/v1/persons/{SECRET} 200")
    logging.getLogger("uvicorn.error").info("uvicorn-error-event")

    out = capsys.readouterr().out
    assert SECRET not in out
    assert " uvicorn.error uvicorn-error-event" in out


def test_configuring_twice_does_not_duplicate_output(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure()
    configure()

    logging.getLogger("app.test").warning("once-event")

    assert capsys.readouterr().out.count("once-event") == 1
