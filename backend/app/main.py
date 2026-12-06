from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.error_handlers import register_error_handlers
from app.api.middleware import (
    REQUEST_ID_HEADER,
    PaymentNoStoreMiddleware,
    RequestIdMiddleware,
    UnhandledExceptionMiddleware,
)
from app.api.router import api_router
from app.clients.firebase import FirebaseTokenVerifier
from app.clients.stripe import StripeGateway
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging

# API設計で使うHTTPメソッド・Requestヘッダーに限定する(Authorizationは
# Firebase ID Token、Content-TypeはJSON送信に必要)
CORS_ALLOW_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]
CORS_ALLOW_HEADERS = ["Authorization", "Content-Type"]
# 別OriginのFrontendが読み取るResponse Header。X-Request-IDは問い合わせ対象の特定、
# Retry-Afterは429のレート制限時の待機制御(API設計12.3)に使う。
CORS_EXPOSE_HEADERS = [REQUEST_ID_HEADER, "Retry-After"]


def health() -> dict[str, str]:
    return {"status": "ok"}


def create_app(settings: Settings) -> FastAPI:
    configure_logging(settings)

    # Swagger UIとOpenAPI Schemaは開発環境のみ公開する
    docs_enabled = settings.docs_enabled
    app = FastAPI(
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )
    register_error_handlers(app)

    # 後から追加したものほど外側になる。内側から順に、
    # 1. 未処理例外→共通形式の500(CORSより内側に置き、500にもCORSヘッダーを付ける)
    # 2. CORS
    # 3. X-Request-ID・アクセスログ(最も外側。CORSのプリフライトにも付ける)
    app.add_middleware(UnhandledExceptionMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_allow_origins),
        allow_methods=CORS_ALLOW_METHODS,
        allow_headers=CORS_ALLOW_HEADERS,
        expose_headers=CORS_EXPOSE_HEADERS,
    )
    app.add_middleware(PaymentNoStoreMiddleware)
    app.add_middleware(RequestIdMiddleware)

    app.state.firebase_token_verifier = FirebaseTokenVerifier(
        settings.firebase_service_account_json
    )
    app.state.stripe_gateway = StripeGateway(settings)

    app.add_api_route("/health", health, methods=["GET"])
    app.include_router(api_router)
    return app


app = create_app(get_settings())
