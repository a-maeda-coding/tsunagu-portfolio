"""対応するerror.codeが定義されていないHTTPステータスの扱い(API設計4.2)。

既存の定義を優先し、対応するcodeがない場合にのみ、405はMETHOD_NOT_ALLOWED、
その他の4xxはBAD_REQUEST、5xxはINTERNAL_SERVER_ERRORで返す。
"""

import asyncio
import re
from collections.abc import Callable

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient

from app.core.exceptions import DEFAULT_MESSAGES, AppError, ErrorCode

SECRET = "dummy-secret-for-test"
USER_TEXT = "架空の本文です"
ERROR_LINE = re.compile(
    r"\[(?P<request_id>[^\]]+)\] app\.api\.errors error response "
    r"status=(?P<status>\d+) code=(?P<code>\S+)"
)
ACCESS_LINE = re.compile(
    r"\[(?P<request_id>[^\]]+)\] app\.access method=\S+ path=\S+ "
    r"status=(?P<status>\S+) duration_ms=[\d.]+"
)

RESPONSE_HEADERS = {
    405: {"Allow": "GET"},
    429: {"Retry-After": "30"},
}


def raise_http(status: int) -> None:
    raise HTTPException(
        status_code=status,
        detail=f"{SECRET} {USER_TEXT}",
        headers={"X-Kept-Header": "kept", **RESPONSE_HEADERS.get(status, {})},
    )


def raise_app_error(kind: str) -> None:
    errors = {
        "invalid-past": AppError(
            400, ErrorCode.INVALID_PAST_RECORD, "選択した過去の記録は使えません。"
        ),
        "person-limit": AppError(
            409, ErrorCode.PERSON_LIMIT_REACHED, "登録できる人数の上限です。"
        ),
        "stage": AppError(
            409, ErrorCode.INVALID_STAGE, "現在の段階では実行できません。"
        ),
        "processing": AppError(
            409, ErrorCode.AI_PROCESSING, "AIによる整理処理を実行中です。"
        ),
        "rate-limit": AppError(429, ErrorCode.RATE_LIMIT_EXCEEDED),
        "ai-502": AppError(
            502, ErrorCode.AI_ORGANIZATION_FAILED, "AIによる整理に失敗しました。"
        ),
        "ai-503": AppError(
            503, ErrorCode.AI_PROPOSAL_FAILED, "会話提案の生成に失敗しました。"
        ),
    }
    raise errors[kind]


def unexpected_failure() -> None:
    raise RuntimeError(f"token={SECRET} text={USER_TEXT}")


def stream_then_fail() -> StreamingResponse:
    def chunks():  # noqa: ANN202
        yield b"partial"
        raise RuntimeError(f"token={SECRET} text={USER_TEXT}")

    return StreamingResponse(chunks())


def build_app(make_app: Callable[..., FastAPI], **settings: str) -> FastAPI:
    app = make_app(**settings)
    app.add_api_route("/raise/{status}", raise_http, methods=["GET"])
    app.add_api_route("/app-error/{kind}", raise_app_error, methods=["GET"])
    app.add_api_route("/unexpected", unexpected_failure, methods=["GET"])
    app.add_api_route("/stream-fail", stream_then_fail, methods=["GET"])
    return app


@pytest.fixture
def client(make_app: Callable[..., FastAPI]) -> TestClient:
    return TestClient(build_app(make_app))


@pytest.fixture
def dev_client(make_app: Callable[..., FastAPI]) -> TestClient:
    return TestClient(build_app(make_app, app_env="development", log_level="DEBUG"))


def assert_common_error(response, status: int, code: ErrorCode) -> None:
    assert response.status_code == status
    assert response.json() == {
        "error": {"code": code.value, "message": DEFAULT_MESSAGES[code]}
    }


def test_405_uses_method_not_allowed_and_keeps_the_allow_header(
    client: TestClient,
) -> None:
    response = client.post("/health")

    assert_common_error(response, 405, ErrorCode.METHOD_NOT_ALLOWED)
    assert response.json()["error"]["message"] == "この操作は許可されていません。"
    assert response.headers["Allow"] == "GET"
    assert "Method Not Allowed" not in response.text


@pytest.mark.parametrize("status", [400, 406, 409, 413, 418, 451])
def test_undefined_4xx_uses_bad_request_and_keeps_the_original_status(
    client: TestClient, status: int
) -> None:
    response = client.get(f"/raise/{status}")

    assert_common_error(response, status, ErrorCode.BAD_REQUEST)
    assert response.json()["error"]["message"] == "リクエストを処理できません。"
    assert response.headers["X-Kept-Header"] == "kept"


@pytest.mark.parametrize("status", [501, 502, 503, 504])
def test_undefined_5xx_uses_internal_server_error_and_keeps_the_original_status(
    client: TestClient, status: int
) -> None:
    response = client.get(f"/raise/{status}")

    assert_common_error(response, status, ErrorCode.INTERNAL_SERVER_ERROR)
    assert response.json()["error"]["message"] == "処理中にエラーが発生しました。"
    assert response.headers["X-Kept-Header"] == "kept"


def test_429_keeps_rate_limit_exceeded_and_the_retry_after_header(
    client: TestClient,
) -> None:
    response = client.get("/raise/429")

    assert_common_error(response, 429, ErrorCode.RATE_LIMIT_EXCEEDED)
    assert response.headers["Retry-After"] == "30"


@pytest.mark.parametrize("status", [400, 405, 409, 429, 501, 503])
def test_detail_of_undefined_statuses_never_reaches_the_response(
    client: TestClient, status: int
) -> None:
    # 回帰テスト: detailに架空のTokenと本文を入れても、応答に出ない
    response = client.get(f"/raise/{status}")

    assert SECRET not in response.text
    assert USER_TEXT not in response.text
    assert SECRET not in str(dict(response.headers))


@pytest.mark.parametrize(
    ("kind", "status", "code", "message"),
    [
        (
            "invalid-past",
            400,
            "INVALID_PAST_RECORD",
            "選択した過去の記録は使えません。",
        ),
        ("person-limit", 409, "PERSON_LIMIT_REACHED", "登録できる人数の上限です。"),
        ("stage", 409, "INVALID_STAGE", "現在の段階では実行できません。"),
        ("processing", 409, "AI_PROCESSING", "AIによる整理処理を実行中です。"),
        (
            "rate-limit",
            429,
            "RATE_LIMIT_EXCEEDED",
            DEFAULT_MESSAGES[ErrorCode.RATE_LIMIT_EXCEEDED],
        ),
        ("ai-502", 502, "AI_ORGANIZATION_FAILED", "AIによる整理に失敗しました。"),
        ("ai-503", 503, "AI_PROPOSAL_FAILED", "会話提案の生成に失敗しました。"),
    ],
)
def test_existing_business_codes_are_not_replaced(
    client: TestClient, kind: str, status: int, code: str, message: str
) -> None:
    response = client.get(f"/app-error/{kind}")

    assert response.status_code == status
    assert response.json() == {"error": {"code": code, "message": message}}


@pytest.mark.parametrize(
    ("method", "path", "status"),
    [
        ("POST", "/health", 405),
        ("GET", "/raise/400", 400),
        ("GET", "/raise/409", 409),
        ("GET", "/raise/503", 503),
        ("GET", "/unexpected", 500),
    ],
)
def test_response_and_logs_are_linked_by_x_request_id(
    client: TestClient,
    capsys: pytest.CaptureFixture[str],
    method: str,
    path: str,
    status: int,
) -> None:
    capsys.readouterr()

    response = client.request(method, path)

    request_id = response.headers["X-Request-ID"]
    out = capsys.readouterr().out
    [access] = [m for ln in out.splitlines() if (m := ACCESS_LINE.search(ln))]
    assert access["request_id"] == request_id
    assert access["status"] == str(status)
    if path != "/unexpected":
        [error] = [m for ln in out.splitlines() if (m := ERROR_LINE.search(ln))] or [
            None
        ]
        if status != 405:
            assert error is not None
            assert error["request_id"] == request_id
            assert error["status"] == str(status)


@pytest.mark.parametrize(
    ("path", "level"),
    [
        ("/raise/400", "INFO"),
        ("/raise/409", "INFO"),
        ("/raise/503", "ERROR"),
        ("/raise/501", "ERROR"),
    ],
)
def test_log_level_of_undefined_statuses(
    client: TestClient, capsys: pytest.CaptureFixture[str], path: str, level: str
) -> None:
    capsys.readouterr()

    client.get(path)

    error_line = next(
        ln for ln in capsys.readouterr().out.splitlines() if "app.api.errors" in ln
    )
    assert f" {level} " in error_line


@pytest.mark.parametrize(
    "path",
    [
        "/raise/400",
        "/raise/405",
        "/raise/409",
        "/raise/429",
        "/raise/503",
        "/unexpected",
    ],
)
@pytest.mark.parametrize("fixture_name", ["client", "dev_client"])
def test_detail_and_exception_text_are_not_logged_at_any_level(
    request: pytest.FixtureRequest,
    capsys: pytest.CaptureFixture[str],
    fixture_name: str,
    path: str,
) -> None:
    # 開発環境(DEBUG)でも、detailや例外の文字列をそのままログへ出さない
    test_client = request.getfixturevalue(fixture_name)
    capsys.readouterr()

    test_client.get(path)

    out = capsys.readouterr().out
    assert SECRET not in out
    assert USER_TEXT not in out


def test_exception_after_the_response_has_started_is_logged_without_its_text(
    make_app: Callable[..., FastAPI], capsys: pytest.CaptureFixture[str]
) -> None:
    test_client = TestClient(build_app(make_app), raise_server_exceptions=False)
    capsys.readouterr()

    test_client.get("/stream-fail")

    out = capsys.readouterr().out
    assert "exception=RuntimeError" in out
    assert SECRET not in out
    assert USER_TEXT not in out


def test_exception_after_the_response_has_started_is_reraised(
    make_app: Callable[..., FastAPI],
) -> None:
    # 応答の開始後は、2つ目の応答(500)を送らず、元の例外をそのまま再送出する
    async def request() -> None:
        transport = httpx.ASGITransport(app=build_app(make_app))
        async with httpx.AsyncClient(
            transport=transport, base_url="http://test"
        ) as async_client:
            await async_client.get("/stream-fail")

    with pytest.raises(RuntimeError, match=SECRET):
        asyncio.run(request())
