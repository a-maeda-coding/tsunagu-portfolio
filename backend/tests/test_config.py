import pytest

from app.core.config import DEFAULT_CORS_ALLOW_ORIGINS, load_settings

_ENV_NAMES = (
    "APP_ENV",
    "LOG_LEVEL",
    "CORS_ALLOW_ORIGINS",
    "FIREBASE_SERVICE_ACCOUNT_JSON",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PRICE_ID",
    "STRIPE_API_VERSION",
    "STRIPE_SUCCESS_URL",
    "STRIPE_CANCEL_URL",
    "STRIPE_TIMEOUT_SECONDS",
)


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in _ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


def test_unset_app_env_is_treated_as_production() -> None:
    settings = load_settings()

    assert settings.app_env == "production"
    assert settings.is_development is False
    assert settings.docs_enabled is False
    assert settings.log_level == "INFO"


def test_development_defaults_to_debug_and_enables_docs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")

    settings = load_settings()

    assert settings.is_development is True
    assert settings.docs_enabled is True
    assert settings.log_level == "DEBUG"


def test_app_env_is_normalized(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "  Development ")

    assert load_settings().app_env == "development"


def test_other_env_names_are_not_development(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "staging")

    settings = load_settings()

    assert settings.is_development is False
    assert settings.docs_enabled is False


def test_log_level_can_be_overridden(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("LOG_LEVEL", "warning")

    assert load_settings().log_level == "WARNING"


def test_invalid_log_level_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LOG_LEVEL", "verbose")

    with pytest.raises(ValueError, match="LOG_LEVEL"):
        load_settings()


def test_debug_is_clamped_to_info_outside_development(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("LOG_LEVEL", "DEBUG")

    assert load_settings().log_level == "INFO"


def test_cors_origins_default_to_localhost_only() -> None:
    assert load_settings().cors_allow_origins == DEFAULT_CORS_ALLOW_ORIGINS
    assert DEFAULT_CORS_ALLOW_ORIGINS == ("http://localhost:3000",)


def test_cors_origins_are_split_and_normalized(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(
        "CORS_ALLOW_ORIGINS", " https://a.example.com/ , http://localhost:3000 ,"
    )

    assert load_settings().cors_allow_origins == (
        "https://a.example.com",
        "http://localhost:3000",
    )


def test_blank_cors_origins_use_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "  ")

    assert load_settings().cors_allow_origins == DEFAULT_CORS_ALLOW_ORIGINS


@pytest.mark.parametrize(
    "value",
    [
        "*",
        "http://localhost:3000,*",
        "https://a.example.com/app",
        "localhost:3000",
    ],
)
def test_invalid_cors_origins_are_rejected(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", value)

    with pytest.raises(ValueError, match="CORS_ALLOW_ORIGINS"):
        load_settings()


def test_firebase_key_is_optional() -> None:
    assert load_settings().firebase_service_account_json is None


@pytest.mark.parametrize("raw", ["", "   "], ids=["empty", "blank"])
def test_blank_firebase_key_is_treated_as_unset(
    monkeypatch: pytest.MonkeyPatch, raw: str
) -> None:
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_JSON", raw)

    assert load_settings().firebase_service_account_json is None


def test_firebase_key_is_loaded_but_hidden_from_repr(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    key = '{"type": "service_account", "private_key": "dummy-secret-for-test"}'
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_JSON", f"  {key}  ")

    settings = load_settings()

    assert settings.firebase_service_account_json == key
    assert "dummy-secret-for-test" not in repr(settings)


def test_stripe_settings_are_optional_and_secrets_are_hidden(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_dummy-secret")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_dummy-secret")
    monkeypatch.setenv("STRIPE_PRICE_ID", "price_test_500")
    monkeypatch.setenv("STRIPE_API_VERSION", "2026-08-26.dahlia")
    monkeypatch.setenv("STRIPE_SUCCESS_URL", "https://example.test/plan")
    monkeypatch.setenv("STRIPE_CANCEL_URL", "https://example.test/plan")
    monkeypatch.setenv("STRIPE_TIMEOUT_SECONDS", "2.5")

    settings = load_settings()

    assert settings.stripe_secret_key == "sk_test_dummy-secret"
    assert settings.stripe_webhook_secret == "whsec_dummy-secret"
    assert settings.stripe_price_id == "price_test_500"
    assert settings.stripe_timeout_seconds == 2.5
    assert "dummy-secret" not in repr(settings)
