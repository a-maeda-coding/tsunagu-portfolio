import asyncio
import re
import uuid
from collections.abc import Callable

import httpx
import pytest
from fastapi import APIRouter, FastAPI, Response
from fastapi.testclient import TestClient

from app.core.logging import get_request_id

SECRET = "dummy-secret-for-test"
USER_TEXT = "架空の本文です"
ACCESS_LINE = re.compile(
    r"\[(?P<request_id>[^\]]+)\] app\.access method=(?P<method>\S+) "
    r"path=(?P<path>\S+) status=(?P<status>\S+) duration_ms=(?P<duration>[\d.]+)"
)


def no_content() -> Response:
    return Response(status_code=204)


def boom() -> None:
    raise RuntimeError(f"token={SECRET} text={USER_TEXT}")


def item(item_id: str) -> dict[str, str]:
    return {"item_id": item_id}


async def slow(name: str, delay: float) -> dict[str, str | None]:
    await asyncio.sleep(delay)
    return {"name": name, "request_id": get_request_id()}


@pytest.fixture
def app(make_app: Callable[..., FastAPI]) -> FastAPI:
    app = make_app()
    app.add_api_route("/no-content", no_content, methods=["GET"], status_code=204)
    app.add_api_route("/boom", boom, methods=["GET"])
    app.add_api_route("/items/{item_id}", item, methods=["GET"])
    app.add_api_route("/slow/{name}", slow, methods=["GET"])
    return app


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    return TestClient(app)


def access_lines(out: str) -> list[re.Match[str]]:
    return [m for ln in out.splitlines() if (m := ACCESS_LINE.search(ln))]


@pytest.mark.parametrize(
    ("method", "path", "status"),
    [
        ("GET", "/health", 200),
        ("GET", "/missing", 404),
        ("GET", "/no-content", 204),
        ("GET", "/boom", 500),
        ("POST", "/health", 405),
    ],
)
def test_every_response_has_a_uuid_request_id(
    client: TestClient, method: str, path: str, status: int
) -> None:
    response = client.request(method, path)

    assert response.status_code == status
    assert uuid.UUID(response.headers["X-Request-ID"]).version == 4


def test_request_ids_are_unique_per_request(client: TestClient) -> None:
    ids = {client.get("/health").headers["X-Request-ID"] for _ in range(5)}

    assert len(ids) == 5


def test_client_supplied_request_id_is_ignored(client: TestClient) -> None:
    response = client.get("/health", headers={"X-Request-ID": "client-supplied-id"})

    assert response.headers["X-Request-ID"] != "client-supplied-id"


def test_request_id_is_cleared_after_the_request(app: FastAPI) -> None:
    # TestClientはアプリを別スレッドで動かすため、resetの有無を確認できない。
    # ASGITransportはテストと同じタスクで動かすので、残存があれば検出できる。
    async def run() -> tuple[str | None, str | None]:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://test"
        ) as async_client:
            before = get_request_id()
            await async_client.get("/health")
            return before, get_request_id()

    assert asyncio.run(run()) == (None, None)


def test_access_log_uses_the_response_request_id(
    client: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    capsys.readouterr()

    response = client.get("/health")

    [line] = access_lines(capsys.readouterr().out)
    assert line["request_id"] == response.headers["X-Request-ID"]
    assert line["method"] == "GET"
    assert line["path"] == "/health"
    assert line["status"] == "200"


def test_access_log_records_the_route_template_not_the_raw_url(
    client: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    capsys.readouterr()

    client.get(f"/items/{SECRET}", params={"q": USER_TEXT})

    out = capsys.readouterr().out
    [line] = access_lines(out)
    assert line["path"] == "/items/{item_id}"
    assert SECRET not in out
    assert USER_TEXT not in out


def test_access_log_includes_the_router_prefix(
    make_app: Callable[..., FastAPI], capsys: pytest.CaptureFixture[str]
) -> None:
    # 業務APIと同じく、prefix付きのrouterへ入れ子で登録したルート
    inner = APIRouter()
    inner.add_api_route("/routed/{item_id}", item, methods=["GET"])
    outer = APIRouter(prefix="/api/v1")
    outer.include_router(inner)
    app = make_app()
    app.include_router(outer)
    capsys.readouterr()

    TestClient(app).get(f"/api/v1/routed/{SECRET}")

    out = capsys.readouterr().out
    [line] = access_lines(out)
    assert line["path"] == "/api/v1/routed/{item_id}"
    assert SECRET not in out


def test_unmatched_path_is_not_logged_raw(
    client: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    capsys.readouterr()

    client.get(f"/nothing/{SECRET}")

    out = capsys.readouterr().out
    [line] = access_lines(out)
    assert line["path"] == "<unmatched>"
    assert line["status"] == "404"
    assert SECRET not in out


def test_unhandled_exception_returns_common_500_and_logs_type_only(
    client: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    capsys.readouterr()

    response = client.get("/boom")

    assert response.status_code == 500
    assert response.json() == {
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "処理中にエラーが発生しました。",
        }
    }
    out = capsys.readouterr().out
    assert SECRET not in out
    assert USER_TEXT not in out
    assert "exception=RuntimeError" in out
    [line] = access_lines(out)
    assert line["status"] == "500"
    assert line["request_id"] == response.headers["X-Request-ID"]
    error_line = next(ln for ln in out.splitlines() if "unhandled exception" in ln)
    assert f"[{response.headers['X-Request-ID']}]" in error_line


def test_request_ids_are_not_mixed_between_concurrent_requests(app: FastAPI) -> None:
    async def run() -> list[httpx.Response]:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://test"
        ) as async_client:
            return await asyncio.gather(
                *[
                    async_client.get(
                        f"/slow/n{i}", params={"delay": 0.01 + (i % 4) * 0.01}
                    )
                    for i in range(20)
                ]
            )

    responses = asyncio.run(run())

    assert {r.headers["X-Request-ID"] for r in responses}.__len__() == 20
    for response in responses:
        assert response.json()["request_id"] == response.headers["X-Request-ID"]
