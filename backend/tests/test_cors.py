from collections.abc import Callable

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ALLOWED = "https://app.example.com"
DENIED = "https://evil.example.com"
SECRET = "dummy-secret-for-test"


def boom() -> None:
    raise RuntimeError(f"token={SECRET}")


def rate_limited() -> None:
    raise HTTPException(429, detail="limit", headers={"Retry-After": "30"})


@pytest.fixture
def client(make_app: Callable[..., FastAPI]) -> TestClient:
    return TestClient(make_app(cors_allow_origins=(ALLOWED, "http://localhost:3000")))


@pytest.fixture
def cors_error_client(make_app: Callable[..., FastAPI]) -> TestClient:
    app = make_app(cors_allow_origins=(ALLOWED, "http://localhost:3000"))
    app.add_api_route("/boom", boom, methods=["GET"])
    app.add_api_route("/rate-limited", rate_limited, methods=["GET"])
    return TestClient(app)


def preflight(
    client: TestClient,
    origin: str,
    method: str = "POST",
    headers: str = "authorization,content-type",
):
    return client.options(
        "/health",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


def test_preflight_from_an_allowed_origin_succeeds(client: TestClient) -> None:
    response = preflight(client, ALLOWED)

    assert response.status_code == 200
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert set(response.headers["Access-Control-Allow-Methods"].split(", ")) == {
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
    }
    allowed_headers = response.headers["Access-Control-Allow-Headers"].lower()
    assert "authorization" in allowed_headers
    assert "content-type" in allowed_headers
    assert "X-Request-ID" in response.headers


def test_preflight_from_a_disallowed_origin_is_rejected(client: TestClient) -> None:
    response = preflight(client, DENIED)

    assert response.status_code == 400
    assert "Access-Control-Allow-Origin" not in response.headers


def test_preflight_with_an_unlisted_method_is_rejected(client: TestClient) -> None:
    assert preflight(client, ALLOWED, method="TRACE").status_code == 400


def test_preflight_with_an_unlisted_header_is_rejected(client: TestClient) -> None:
    assert (
        preflight(client, ALLOWED, headers="authorization,x-custom").status_code == 400
    )


def exposed_headers(response) -> set[str]:
    value = response.headers["Access-Control-Expose-Headers"]
    return {name.strip() for name in value.split(",")}


def test_request_id_and_retry_after_are_exposed_to_allowed_origins(
    client: TestClient,
) -> None:
    response = client.get("/health", headers={"Origin": ALLOWED})

    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert exposed_headers(response) == {"X-Request-ID", "Retry-After"}


def test_error_responses_also_have_cors_headers(client: TestClient) -> None:
    response = client.get("/nothing", headers={"Origin": ALLOWED})

    assert response.status_code == 404
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert exposed_headers(response) == {"X-Request-ID", "Retry-After"}


def test_unhandled_exception_500_has_cors_headers(
    cors_error_client: TestClient,
) -> None:
    # 回帰テスト: 未処理例外の500応答にも、許可OriginにはCORSヘッダーを付ける。
    # Frontendがエラー本文とX-Request-IDを読み取れるようにするため。
    response = cors_error_client.get("/boom", headers={"Origin": ALLOWED})

    assert response.status_code == 500
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert exposed_headers(response) == {"X-Request-ID", "Retry-After"}
    assert response.headers["X-Request-ID"]
    assert response.json() == {
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "処理中にエラーが発生しました。",
        }
    }
    assert SECRET not in response.text


def test_unhandled_exception_500_gets_no_cors_headers_for_other_origins(
    cors_error_client: TestClient,
) -> None:
    denied = cors_error_client.get("/boom", headers={"Origin": DENIED})
    no_origin = cors_error_client.get("/boom")

    for response in (denied, no_origin):
        assert response.status_code == 500
        assert "Access-Control-Allow-Origin" not in response.headers
        assert response.headers["X-Request-ID"]


def test_429_retry_after_is_kept_and_exposed_to_allowed_origins(
    cors_error_client: TestClient,
) -> None:
    response = cors_error_client.get("/rate-limited", headers={"Origin": ALLOWED})

    assert response.status_code == 429
    assert response.headers["Retry-After"] == "30"
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert "Retry-After" in exposed_headers(response)


@pytest.mark.parametrize("origin", [ALLOWED, DENIED])
def test_preflight_responses_have_a_request_id(client: TestClient, origin: str) -> None:
    # 許可・拒否のどちらのプリフライトにも、X-Request-IDを付ける
    assert preflight(client, origin).headers["X-Request-ID"]


def test_disallowed_origin_gets_no_cors_headers(client: TestClient) -> None:
    response = client.get("/health", headers={"Origin": DENIED})

    assert "Access-Control-Allow-Origin" not in response.headers


def test_only_localhost_is_allowed_by_default(
    make_app: Callable[..., FastAPI],
) -> None:
    client = TestClient(make_app())

    local = client.get("/health", headers={"Origin": "http://localhost:3000"})
    other = client.get("/health", headers={"Origin": ALLOWED})

    assert local.headers["Access-Control-Allow-Origin"] == "http://localhost:3000"
    assert "Access-Control-Allow-Origin" not in other.headers


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_swagger_ui_and_openapi_are_available_in_development(
    make_app: Callable[..., FastAPI], path: str
) -> None:
    client = TestClient(make_app(app_env="development", log_level="DEBUG"))

    assert client.get(path).status_code == 200


@pytest.mark.parametrize("app_env", ["production", "staging"])
@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_swagger_ui_and_openapi_are_disabled_outside_development(
    make_app: Callable[..., FastAPI], app_env: str, path: str
) -> None:
    client = TestClient(make_app(app_env=app_env))

    response = client.get(path)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert client.get("/health").status_code == 200
