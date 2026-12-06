import logging
import time
import uuid

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.error_handlers import error_response
from app.core.exceptions import DEFAULT_MESSAGES, ErrorCode
from app.core.logging import reset_request_id, set_request_id

REQUEST_ID_HEADER = "X-Request-ID"
UNMATCHED_PATH = "<unmatched>"

# FastAPIが標準で提供するパス。ID等を含まない固定の値なので、そのまま記録してよい。
_FIXED_PATHS = frozenset({"/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"})

access_logger = logging.getLogger("app.access")
error_logger = logging.getLogger("app.api")

_PAYMENT_PATHS = (
    "/api/v1/me/plan",
    "/api/v1/me/free-person",
    "/api/v1/me/purchases",
    "/api/v1/webhooks/stripe",
)


def _route_template(scope: Scope) -> str:
    """ログに記録する対象API。実際のID・クエリを含まないルートの形で返す。"""
    # include_routerで登録したルートでは、scope["route"].pathにrouterのprefix
    # (/api/v1等)が含まれない。FastAPIが記録する、prefixを含めたルートの形を優先する。
    fastapi_scope = scope.get("fastapi")
    if isinstance(fastapi_scope, dict):
        context = fastapi_scope.get("effective_route_context")
        path = getattr(context, "path", None)
        if isinstance(path, str):
            return path
    path = getattr(scope.get("route"), "path", None)
    if isinstance(path, str):
        return path
    if scope.get("path") in _FIXED_PATHS:
        return scope["path"]
    return UNMATCHED_PATH


class UnhandledExceptionMiddleware:
    """未処理の例外を、共通Error Response形式の500に変換する。

    500応答にもCORSヘッダーが付くよう、CORSミドルウェアより内側に置く。
    応答の開始後に起きた例外は、ログに記録して再送出する。
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        response_started = False

        async def send_tracking_start(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, send_tracking_start)
        except Exception:
            error_logger.error("unhandled exception", exc_info=True)
            if response_started:
                raise
            response = error_response(
                500,
                ErrorCode.INTERNAL_SERVER_ERROR,
                DEFAULT_MESSAGES[ErrorCode.INTERNAL_SERVER_ERROR],
            )
            await response(scope, receive, send)


class RequestIdMiddleware:
    """全てのHTTP応答にX-Request-IDを付与し、同じIDでアクセスログを記録する。

    最も外側に置き、CORSのプリフライト応答にも付与する。
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # クライアントから送られたX-Request-IDは使わず、常にBackendで生成する
        request_id = str(uuid.uuid4())
        scope.setdefault("state", {})["request_id"] = request_id
        token = set_request_id(request_id)
        started_at = time.perf_counter()
        status_code: int | None = None

        async def send_with_request_id(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            duration_ms = (time.perf_counter() - started_at) * 1000
            access_logger.info(
                "method=%s path=%s status=%s duration_ms=%.1f",
                scope["method"],
                _route_template(scope),
                status_code if status_code is not None else "-",
                duration_ms,
            )
            reset_request_id(token)


class PaymentNoStoreMiddleware:
    """Prevent payment state and Checkout URLs from being cached."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not any(
            scope.get("path", "").startswith(path) for path in _PAYMENT_PATHS
        ):
            await self.app(scope, receive, send)
            return

        async def send_no_store(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_no_store)
