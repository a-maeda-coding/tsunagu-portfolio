import logging
from collections.abc import Callable

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

from app.core.exceptions import DEFAULT_MESSAGES, AppError, ErrorCode

SECRET = "dummy-secret-for-test"
USER_TEXT = "架空の本文です"


class Note(BaseModel):
    conversation_note: str = Field(max_length=5)
    count: int


def raise_http(status: int) -> None:
    headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
    raise HTTPException(
        status_code=status, detail=f"{SECRET} {USER_TEXT}", headers=headers
    )


def raise_app_error(kind: str) -> None:
    errors = {
        "stage": AppError(
            409, ErrorCode.INVALID_STAGE, "現在の段階では実行できません。"
        ),
        "exists": AppError(
            409, ErrorCode.CONVERSATION_SESSION_EXISTS, "途中の会話があります。"
        ),
        "default": AppError(404, ErrorCode.NOT_FOUND),
        "server": AppError(500, ErrorCode.INTERNAL_SERVER_ERROR),
    }
    raise errors[kind]


def create_note(note: Note) -> dict[str, str]:
    return {"status": "ok"}


@pytest.fixture
def client(make_app: Callable[..., FastAPI]) -> TestClient:
    app = make_app()
    app.add_api_route("/raise/{status}", raise_http, methods=["GET"])
    app.add_api_route("/app-error/{kind}", raise_app_error, methods=["GET"])
    app.add_api_route("/notes", create_note, methods=["POST"])
    return TestClient(app)


def error_records(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.name == "app.api.errors"]


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (401, "AUTHENTICATION_REQUIRED"),
        (403, "ACCESS_DENIED"),
        (404, "NOT_FOUND"),
        (422, "VALIDATION_ERROR"),
        (500, "INTERNAL_SERVER_ERROR"),
    ],
)
def test_http_exceptions_use_the_common_error_format(
    client: TestClient, caplog: pytest.LogCaptureFixture, status: int, code: str
) -> None:
    response = client.get(f"/raise/{status}")

    assert response.status_code == status
    assert response.json() == {
        "error": {"code": code, "message": DEFAULT_MESSAGES[ErrorCode(code)]}
    }
    assert "X-Request-ID" in response.headers
    # HTTPExceptionのdetailは、応答にもログにも出さない
    assert SECRET not in response.text
    assert USER_TEXT not in response.text
    assert SECRET not in caplog.text
    assert USER_TEXT not in caplog.text


def test_http_exception_headers_are_kept(client: TestClient) -> None:
    response = client.get("/raise/401")

    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_unknown_path_returns_the_common_404(client: TestClient) -> None:
    response = client.get("/nothing")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_validation_error_returns_422_without_the_input(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    response = client.post(
        "/notes", json={"conversation_note": USER_TEXT * 3, "count": "abc"}
    )

    assert response.status_code == 422
    assert response.json() == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "入力内容を確認してください。",
        }
    }
    assert USER_TEXT not in response.text
    assert "abc" not in response.text
    [record] = error_records(caplog)
    assert "error_types=int_parsing,string_too_long" in record.getMessage()
    assert USER_TEXT not in caplog.text
    assert "abc" not in caplog.text


def test_missing_field_and_broken_json_are_validation_errors(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    missing = client.post("/notes", json={})
    broken = client.post(
        "/notes",
        content=f'{{"conversation_note": "{USER_TEXT}',
        headers={"Content-Type": "application/json"},
    )

    for response in (missing, broken):
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"
        assert USER_TEXT not in response.text
    assert USER_TEXT not in caplog.text


def test_app_error_returns_the_given_status_code_and_message(
    client: TestClient,
) -> None:
    response = client.get("/app-error/stage")

    assert response.status_code == 409
    assert response.json() == {
        "error": {
            "code": "INVALID_STAGE",
            "message": "現在の段階では実行できません。",
        }
    }


def test_app_error_falls_back_to_the_default_message(client: TestClient) -> None:
    response = client.get("/app-error/default")

    assert response.status_code == 404
    assert response.json()["error"]["message"] == "対象のリソースが見つかりません。"


def test_app_error_without_a_message_requires_one_for_business_codes() -> None:
    with pytest.raises(ValueError, match="INVALID_PAST_RECORD"):
        AppError(400, ErrorCode.INVALID_PAST_RECORD)


@pytest.mark.parametrize(
    ("path", "level"),
    [
        ("/raise/401", logging.WARNING),
        ("/raise/403", logging.WARNING),
        ("/raise/404", logging.INFO),
        ("/raise/500", logging.ERROR),
        ("/app-error/stage", logging.WARNING),
        ("/app-error/exists", logging.INFO),
        ("/app-error/server", logging.ERROR),
    ],
)
def test_log_level_follows_the_kind_of_error(
    client: TestClient, caplog: pytest.LogCaptureFixture, path: str, level: int
) -> None:
    client.get(path)

    [record] = error_records(caplog)
    assert record.levelno == level


def test_error_codes_match_the_api_design() -> None:
    assert {code.value for code in ErrorCode} == {
        "AUTHENTICATION_REQUIRED",
        "ACCESS_DENIED",
        "NOT_FOUND",
        "INTERNAL_SERVER_ERROR",
        "PERSON_LIMIT_REACHED",
        "CONVERSATION_SESSION_EXISTS",
        "INVALID_PAST_RECORD",
        "INVALID_STAGE_TRANSITION",
        "INVALID_STAGE",
        "AI_PROPOSAL_FAILED",
        "AI_ORGANIZATION_FAILED",
        "AI_PROCESSING",
        "CONVERSATION_NOTE_CHANGED",
        "RECORD_INVALIDATED",
        "VALIDATION_ERROR",
        "RATE_LIMIT_EXCEEDED",
        "FREE_PERSON_ALREADY_SELECTED",
        "PLAN_STATE_CHANGED",
        "FAMILY_PLAN_ACTIVE",
        "PERSON_REGISTRATION_REQUIRED",
        "PURCHASE_PENDING",
        "PAYMENT_STATUS_UNAVAILABLE",
        "FREE_PERSON_SELECTION_REQUIRED",
        "FAMILY_PLAN_REQUIRED",
        "METHOD_NOT_ALLOWED",
        "BAD_REQUEST",
    }
