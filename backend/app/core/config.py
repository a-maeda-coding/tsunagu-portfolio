import os
import re
from dataclasses import dataclass, field
from functools import lru_cache

DEVELOPMENT_ENV = "development"
LOG_LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL")
DEFAULT_CORS_ALLOW_ORIGINS = ("http://localhost:3000",)

_ORIGIN_PATTERN = re.compile(r"^https?://[^/\s]+$")


@dataclass(frozen=True)
class Settings:
    app_env: str
    log_level: str
    cors_allow_origins: tuple[str, ...]
    # Firebaseのサービスアカウント鍵(JSON文字列)。秘密情報のためreprに含めない。
    # 未設定でも起動でき、Token検証を行う時点で設定不備として扱う。
    firebase_service_account_json: str | None = field(default=None, repr=False)
    stripe_secret_key: str | None = field(default=None, repr=False)
    stripe_webhook_secret: str | None = field(default=None, repr=False)
    stripe_price_id: str | None = None
    stripe_api_version: str = "2026-08-26.dahlia"
    stripe_success_url: str | None = None
    stripe_cancel_url: str | None = None
    stripe_timeout_seconds: float = 3.0

    @property
    def is_development(self) -> bool:
        return self.app_env == DEVELOPMENT_ENV

    @property
    def docs_enabled(self) -> bool:
        return self.is_development


def _parse_log_level(raw: str, is_development: bool) -> str:
    if not raw:
        return "DEBUG" if is_development else "INFO"
    level = raw.upper()
    if level not in LOG_LEVELS:
        raise ValueError(
            f"LOG_LEVEL は {', '.join(LOG_LEVELS)} のいずれかを指定してください。"
        )
    if level == "DEBUG" and not is_development:
        return "INFO"
    return level


def _parse_cors_origins(raw: str) -> tuple[str, ...]:
    origins = tuple(
        origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()
    )
    if not origins:
        return DEFAULT_CORS_ALLOW_ORIGINS
    for origin in origins:
        if origin == "*" or not _ORIGIN_PATTERN.match(origin):
            raise ValueError(
                "CORS_ALLOW_ORIGINS には、http:// または https:// で始まる"
                "Originをカンマ区切りで指定してください（*は指定できません）。"
            )
    return origins


def load_settings() -> Settings:
    # APP_ENV未設定時は本番扱いにする。
    # DEBUGログやSwagger UIが意図せず有効にならないようにするため。
    app_env = os.environ.get("APP_ENV", "").strip().lower() or "production"
    is_development = app_env == DEVELOPMENT_ENV
    return Settings(
        app_env=app_env,
        log_level=_parse_log_level(
            os.environ.get("LOG_LEVEL", "").strip(), is_development
        ),
        cors_allow_origins=_parse_cors_origins(
            os.environ.get("CORS_ALLOW_ORIGINS", "")
        ),
        firebase_service_account_json=(
            os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip() or None
        ),
        stripe_secret_key=(os.environ.get("STRIPE_SECRET_KEY", "").strip() or None),
        stripe_webhook_secret=(
            os.environ.get("STRIPE_WEBHOOK_SECRET", "").strip() or None
        ),
        stripe_price_id=os.environ.get("STRIPE_PRICE_ID", "").strip() or None,
        stripe_api_version=(
            os.environ.get("STRIPE_API_VERSION", "").strip() or "2026-08-26.dahlia"
        ),
        stripe_success_url=(os.environ.get("STRIPE_SUCCESS_URL", "").strip() or None),
        stripe_cancel_url=(os.environ.get("STRIPE_CANCEL_URL", "").strip() or None),
        stripe_timeout_seconds=float(
            os.environ.get("STRIPE_TIMEOUT_SECONDS", "").strip() or "3"
        ),
    )


@lru_cache
def get_settings() -> Settings:
    return load_settings()
