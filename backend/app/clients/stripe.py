"""Stripe SDK boundary.

Stripe objects are converted to plain dictionaries here so business logic does not
depend on SDK resource classes. Raw payloads, Checkout URLs, and provider errors are
never logged.
"""

from dataclasses import dataclass
from urllib.parse import urlparse

import stripe

from app.core.config import Settings


class StripeConfigError(RuntimeError):
    pass


class StripeUnavailableError(RuntimeError):
    pass


class StripeServerError(StripeUnavailableError):
    """Stripe returned a server error for the request."""


class StripeRequestError(RuntimeError):
    pass


class StripeResponseError(StripeRequestError):
    """Stripe returned a response that could not be converted safely."""


class StripeCreateResultUnknownError(StripeUnavailableError):
    """Checkout may exist, but its successful response could not be used."""


class StripeRequestInProgressError(RuntimeError):
    pass


class StripeSignatureError(RuntimeError):
    pass


@dataclass(frozen=True)
class StripeCheckoutConfig:
    price_id: str
    api_version: str
    success_url: str
    cancel_url: str


@dataclass(frozen=True)
class StripePage:
    data: list[dict[str, object]]
    has_more: bool


class StripeGateway:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def checkout_config(self) -> StripeCheckoutConfig:
        settings = self._settings
        if not settings.stripe_secret_key or not settings.stripe_secret_key.startswith(
            "sk_test_"
        ):
            raise StripeConfigError("Stripe test secret key is not configured")
        if not settings.stripe_price_id or not settings.stripe_price_id.startswith(
            "price_"
        ):
            raise StripeConfigError("Stripe price is not configured")
        for value in (settings.stripe_success_url, settings.stripe_cancel_url):
            if value is None:
                raise StripeConfigError("Stripe return URL is not configured")
            parsed = urlparse(value)
            if (
                parsed.scheme not in {"http", "https"}
                or not parsed.netloc
                or parsed.path.rstrip("/") != "/plan"
            ):
                raise StripeConfigError("Stripe return URL must target /plan")
        if settings.stripe_timeout_seconds <= 0:
            raise StripeConfigError("Stripe timeout must be positive")
        return StripeCheckoutConfig(
            price_id=settings.stripe_price_id,
            api_version=settings.stripe_api_version,
            success_url=settings.stripe_success_url,
            cancel_url=settings.stripe_cancel_url,
        )

    def _client(
        self, api_version: str, timeout_seconds: float | None = None
    ) -> stripe.StripeClient:
        secret = self._settings.stripe_secret_key
        if not secret:
            raise StripeConfigError("Stripe secret key is not configured")
        configured_timeout = self._settings.stripe_timeout_seconds
        timeout = (
            configured_timeout
            if timeout_seconds is None
            else min(configured_timeout, timeout_seconds)
        )
        if timeout <= 0:
            raise StripeUnavailableError()
        return stripe.StripeClient(
            secret,
            stripe_version=api_version,
            max_network_retries=0,
            http_client=stripe.RequestsClient(timeout=timeout),
        )

    @staticmethod
    def _convert(resource: object) -> dict[str, object]:
        to_dict = getattr(resource, "to_dict", None)
        if not callable(to_dict):
            raise StripeResponseError("Unexpected Stripe response")
        result = to_dict()
        if not isinstance(result, dict):
            raise StripeResponseError("Unexpected Stripe response")
        return result

    @staticmethod
    def _raise_safe(exc: stripe.error.StripeError) -> None:
        http_status = exc.http_status or 0
        if isinstance(exc, stripe.error.APIError) and 500 <= http_status < 600:
            raise StripeServerError() from None
        if isinstance(
            exc,
            (
                stripe.error.APIConnectionError,
                stripe.error.RateLimitError,
                stripe.error.APIError,
            ),
        ):
            raise StripeUnavailableError() from None
        if isinstance(
            exc, (stripe.error.AuthenticationError, stripe.error.PermissionError)
        ):
            raise StripeConfigError("Stripe authentication is unavailable") from None
        raise StripeRequestError() from None

    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        try:
            resource = self._client(api_version).v1.checkout.sessions.create(
                params,
                {"idempotency_key": idempotency_key},
            )
        except stripe.error.StripeError as exc:
            if isinstance(exc, stripe.error.IdempotencyError) or exc.http_status == 409:
                raise StripeRequestInProgressError() from None
            self._raise_safe(exc)
        try:
            return self._convert(resource)
        except StripeResponseError:
            # Stripe accepted the create request, so the existence of a Session is
            # unknown even though the SDK response could not be converted.
            raise StripeCreateResultUnknownError() from None

    def retrieve_checkout(
        self,
        session_id: str,
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> dict[str, object]:
        try:
            resource = self._client(
                api_version, timeout_seconds
            ).v1.checkout.sessions.retrieve(
                session_id,
                {"expand": ["line_items.data.price"]},
            )
        except stripe.error.StripeError as exc:
            self._raise_safe(exc)
        return self._convert(resource)

    def list_checkout_sessions(
        self,
        params: dict[str, object],
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> StripePage:
        try:
            resource = self._client(
                api_version, timeout_seconds
            ).v1.checkout.sessions.list(params)
        except stripe.error.StripeError as exc:
            self._raise_safe(exc)
        converted = self._convert(resource)
        raw_data = converted.get("data")
        if not isinstance(raw_data, list):
            raise StripeRequestError("Unexpected Stripe response")
        data = [item for item in raw_data if isinstance(item, dict)]
        return StripePage(data=data, has_more=converted.get("has_more") is True)

    def list_events(
        self,
        params: dict[str, object],
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> StripePage:
        try:
            resource = self._client(api_version, timeout_seconds).v1.events.list(params)
        except stripe.error.StripeError as exc:
            self._raise_safe(exc)
        converted = self._convert(resource)
        raw_data = converted.get("data")
        if not isinstance(raw_data, list):
            raise StripeRequestError("Unexpected Stripe response")
        data = [item for item in raw_data if isinstance(item, dict)]
        return StripePage(data=data, has_more=converted.get("has_more") is True)

    def construct_event(
        self, payload: bytes, signature: str | None
    ) -> dict[str, object]:
        secret = self._settings.stripe_webhook_secret
        if not secret:
            raise StripeConfigError("Stripe webhook secret is not configured")
        try:
            event = stripe.Webhook.construct_event(payload, signature, secret)
        except (ValueError, stripe.error.SignatureVerificationError):
            raise StripeSignatureError() from None
        return self._convert(event)
