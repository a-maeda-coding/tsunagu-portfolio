import hashlib
import hmac
import time

import pytest
import stripe

from app.clients.stripe import (
    StripeConfigError,
    StripeCreateResultUnknownError,
    StripeGateway,
    StripeRequestError,
    StripeRequestInProgressError,
    StripeServerError,
    StripeSignatureError,
    StripeUnavailableError,
)
from app.core.config import Settings


def settings(**overrides) -> Settings:
    values = {
        "app_env": "development",
        "log_level": "DEBUG",
        "cors_allow_origins": ("http://localhost:3000",),
        "stripe_secret_key": "sk_test_fixture",
        "stripe_webhook_secret": "whsec_fixture",
        "stripe_price_id": "price_fixture",
        "stripe_api_version": "2026-08-26.dahlia",
        "stripe_success_url": "http://localhost:3000/plan",
        "stripe_cancel_url": "http://localhost:3000/plan",
        "stripe_timeout_seconds": 3.0,
    }
    values.update(overrides)
    return Settings(**values)


def test_checkout_config_rejects_live_key_and_non_plan_return_url() -> None:
    with pytest.raises(StripeConfigError):
        StripeGateway(settings(stripe_secret_key="sk_live_fixture")).checkout_config()
    with pytest.raises(StripeConfigError):
        StripeGateway(
            settings(stripe_success_url="https://example.test/success")
        ).checkout_config()


def test_request_timeout_is_capped_by_configured_per_request_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    timeouts: list[float] = []

    class DummyRequestsClient:
        def __init__(self, *, timeout: float) -> None:
            timeouts.append(timeout)

    class DummyStripeClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

    monkeypatch.setattr(stripe, "RequestsClient", DummyRequestsClient)
    monkeypatch.setattr(stripe, "StripeClient", DummyStripeClient)
    gateway = StripeGateway(settings(stripe_timeout_seconds=3.0))

    gateway._client("2026-08-26.dahlia", timeout_seconds=10.0)
    gateway._client("2026-08-26.dahlia", timeout_seconds=2.0)
    gateway._client("2026-08-26.dahlia")

    assert timeouts == [3.0, 2.0, 3.0]


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (stripe.error.APIConnectionError("fixture"), StripeUnavailableError),
        (
            stripe.error.APIError("fixture", http_status=409),
            StripeUnavailableError,
        ),
        (stripe.error.APIError("fixture"), StripeUnavailableError),
        (stripe.error.APIError("fixture", http_status=500), StripeServerError),
        (stripe.error.APIError("fixture", http_status=502), StripeServerError),
        (
            stripe.error.InvalidRequestError("fixture", param="fixture"),
            StripeRequestError,
        ),
    ],
)
def test_stripe_sdk_errors_are_classified_without_exposing_provider_message(
    error: stripe.error.StripeError, expected: type[RuntimeError]
) -> None:
    with pytest.raises(expected) as exc_info:
        StripeGateway._raise_safe(error)

    assert type(exc_info.value) is expected
    assert str(exc_info.value) == ""


@pytest.mark.parametrize(
    "error",
    [
        stripe.error.IdempotencyError("fixture"),
        stripe.error.APIError("fixture", http_status=409),
    ],
)
def test_checkout_create_conflict_is_request_in_progress(
    monkeypatch: pytest.MonkeyPatch, error: stripe.error.StripeError
) -> None:
    class DummySessions:
        @staticmethod
        def create(params, options):
            raise error

    class DummyCheckout:
        sessions = DummySessions()

    class DummyV1:
        checkout = DummyCheckout()

    class DummyClient:
        v1 = DummyV1()

    gateway = StripeGateway(settings())
    monkeypatch.setattr(gateway, "_client", lambda api_version: DummyClient())

    with pytest.raises(StripeRequestInProgressError) as exc_info:
        gateway.create_checkout({}, "purchase-fixture", "2026-08-26.dahlia")

    assert str(exc_info.value) == ""


def test_checkout_retrieve_conflict_is_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class DummySessions:
        @staticmethod
        def retrieve(session_id, params):
            raise stripe.error.APIError("fixture", http_status=409)

    class DummyCheckout:
        sessions = DummySessions()

    class DummyV1:
        checkout = DummyCheckout()

    class DummyClient:
        v1 = DummyV1()

    gateway = StripeGateway(settings())
    monkeypatch.setattr(
        gateway, "_client", lambda api_version, timeout=None: DummyClient()
    )

    with pytest.raises(StripeUnavailableError) as exc_info:
        gateway.retrieve_checkout("cs_fixture", "2026-08-26.dahlia")

    assert type(exc_info.value) is StripeUnavailableError
    assert str(exc_info.value) == ""


def test_checkout_create_conversion_failure_is_result_unknown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class DummySessions:
        @staticmethod
        def create(params, options):
            return object()

    class DummyCheckout:
        sessions = DummySessions()

    class DummyV1:
        checkout = DummyCheckout()

    class DummyClient:
        v1 = DummyV1()

    gateway = StripeGateway(settings())
    monkeypatch.setattr(gateway, "_client", lambda api_version: DummyClient())

    with pytest.raises(StripeCreateResultUnknownError) as exc_info:
        gateway.create_checkout({}, "purchase-fixture", "2026-08-26.dahlia")

    assert str(exc_info.value) == ""


@pytest.mark.parametrize("signature", [None, "invalid-signature"])
def test_missing_or_invalid_webhook_signature_is_rejected_by_stripe_sdk(
    signature: str | None,
) -> None:
    gateway = StripeGateway(settings())

    with pytest.raises(StripeSignatureError):
        gateway.construct_event(b'{"id":"evt_fixture"}', signature)


def test_valid_webhook_signature_is_verified_and_converted_recursively() -> None:
    gateway = StripeGateway(settings())
    payload = (
        b'{"id":"evt_fixture","object":"event",'
        b'"type":"payment_intent.succeeded","created":1,'
        b'"data":{"object":{"id":"pi_fixture",'
        b'"object":"payment_intent","metadata":{"purchase_id":"fixture"}}}}'
    )
    timestamp = int(time.time())
    signed = f"{timestamp}.".encode() + payload
    signature = hmac.new(b"whsec_fixture", signed, hashlib.sha256).hexdigest()

    event = gateway.construct_event(payload, f"t={timestamp},v1={signature}")

    assert isinstance(event["data"], dict)
    assert isinstance(event["data"]["object"], dict)
    assert event["data"]["object"]["metadata"] == {"purchase_id": "fixture"}
