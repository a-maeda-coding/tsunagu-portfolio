import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_stripe_gateway, get_token_verifier
from app.clients.stripe import StripeCheckoutConfig, StripePage, StripeSignatureError
from app.db.models import PaymentPurchase, Person, User, UserPlanState

TOKEN = "payment-api-token"
FIREBASE_UID = "payment-api-user"


class FakeVerifier:
    def verify(self, id_token: str) -> str:
        assert id_token == TOKEN
        return FIREBASE_UID


class ApiStripeGateway:
    def __init__(self) -> None:
        self.create_calls = 0
        self.event: dict[str, object] = {"id": "ignored", "type": "customer.created"}

    def checkout_config(self) -> StripeCheckoutConfig:
        return StripeCheckoutConfig(
            price_id="price_test_500",
            api_version="2026-08-26.dahlia",
            success_url="https://example.test/plan",
            cancel_url="https://example.test/plan",
        )

    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.create_calls += 1
        purchase_id = params["metadata"]["purchase_id"]
        return {
            "id": "cs_test_api",
            "livemode": False,
            "mode": "payment",
            "amount_total": 500,
            "currency": "jpy",
            "metadata": {"purchase_id": purchase_id},
            "status": "open",
            "payment_status": "unpaid",
            "url": "https://checkout.stripe.test/api-session",
        }

    def retrieve_checkout(
        self,
        session_id: str,
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> dict[str, object]:
        raise AssertionError("unexpected checkout retrieval")

    def list_checkout_sessions(
        self,
        params: dict[str, object],
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> StripePage:
        return StripePage(data=[], has_more=False)

    def list_events(
        self,
        params: dict[str, object],
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> StripePage:
        return StripePage(data=[], has_more=False)

    def construct_event(
        self, payload: bytes, signature: str | None
    ) -> dict[str, object]:
        if signature != "test-signature":
            raise StripeSignatureError()
        return self.event


@pytest.fixture
def payment_api(
    make_app: Callable[..., FastAPI], db_session: Session
) -> tuple[TestClient, User, Person, ApiStripeGateway]:
    user = User(firebase_uid=FIREBASE_UID)
    db_session.add(user)
    db_session.flush()
    db_session.add(UserPlanState(user_id=user.id, selection_epoch=0))
    person = Person(user_id=user.id, display_name="架空本人", relationship="other")
    db_session.add(person)
    db_session.flush()
    gateway = ApiStripeGateway()
    app = make_app()
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_token_verifier] = FakeVerifier
    app.dependency_overrides[get_stripe_gateway] = lambda: gateway
    return TestClient(app), user, person, gateway


def auth() -> dict[str, str]:
    return {"Authorization": f"Bearer {TOKEN}"}


def test_get_plan_returns_complete_contract_and_no_store(payment_api) -> None:
    client, _, _, _ = payment_api

    response = client.get("/api/v1/me/plan", headers=auth())

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "plan": "free",
        "valid_from": None,
        "valid_until": None,
        "free_person_id": None,
        "selection_epoch": 0,
        "free_person_selection_required": True,
        "person_count": 1,
        "can_add_person": False,
        "purchase_id": None,
        "purchase_status": "none",
        "purchase_action": "create",
    }


def test_put_free_person_and_repeat_returns_same_selection(payment_api) -> None:
    client, _, person, _ = payment_api
    body = {"person_id": str(person.id), "selection_epoch": 0}

    first = client.put("/api/v1/me/free-person", headers=auth(), json=body)
    second = client.put("/api/v1/me/free-person", headers=auth(), json=body)

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["free_person_id"] == str(person.id)
    assert second.json()["free_person_id"] == str(person.id)


def test_put_free_person_auto_selection_rejects_multiple_persons(
    payment_api, db_session: Session
) -> None:
    client, user, person, _ = payment_api
    db_session.add(
        Person(user_id=user.id, display_name="架空本人2", relationship="other")
    )
    db_session.flush()

    response = client.put(
        "/api/v1/me/free-person",
        headers=auth(),
        json={
            "person_id": str(person.id),
            "selection_epoch": 0,
            "only_if_sole_person": True,
        },
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "PLAN_STATE_CHANGED"
    state = db_session.get(UserPlanState, user.id)
    assert state is not None
    assert state.free_person_id is None
    assert state.free_selection_epoch is None


def test_post_purchase_returns_201_and_checkout_url(payment_api) -> None:
    client, _, _, _ = payment_api

    response = client.post("/api/v1/me/purchases", headers=auth())

    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    assert uuid.UUID(response.json()["purchase_id"])
    assert response.json()["checkout_url"].startswith("https://")


def test_reconcile_returns_retry_creation_without_creating_checkout(
    payment_api, db_session: Session
) -> None:
    client, user, _, _ = payment_api
    purchase = PaymentPurchase(
        user_id=user.id,
        status="creating",
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
        first_create_attempt_at=datetime.now(UTC),
    )
    db_session.add(purchase)
    db_session.flush()

    response = client.post(
        f"/api/v1/me/purchases/{purchase.id}/reconcile", headers=auth()
    )

    assert response.status_code == 200
    assert response.json()["purchase_id"] == str(purchase.id)
    assert response.json()["purchase_status"] == "creating"
    assert response.json()["purchase_action"] == "retry_creation"


def test_webhook_is_unauthenticated_but_signature_boundary_is_used(payment_api) -> None:
    client, _, _, _ = payment_api

    response = client.post(
        "/api/v1/webhooks/stripe",
        content=b"fixture",
        headers={"Stripe-Signature": "test-signature"},
    )

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"received": True}


@pytest.mark.parametrize("headers", [{}, {"Stripe-Signature": "invalid"}])
def test_webhook_rejects_missing_or_invalid_signature(payment_api, headers) -> None:
    client, _, _, _ = payment_api

    response = client.post(
        "/api/v1/webhooks/stripe", content=b"fixture", headers=headers
    )

    assert response.status_code == 400
    assert response.headers["cache-control"] == "no-store"


def test_purchase_retry_rejects_explicit_null(payment_api) -> None:
    client, _, _, gateway = payment_api

    response = client.post(
        "/api/v1/me/purchases",
        headers=auth(),
        json={"retry_purchase_id": None},
    )

    assert response.status_code == 422
    assert gateway.create_calls == 0


def test_purchase_endpoints_reject_other_users_purchase_and_missing_purchase(
    payment_api, db_session: Session
) -> None:
    client, _, _, gateway = payment_api
    other = User(firebase_uid=f"other-{uuid.uuid4()}")
    db_session.add(other)
    db_session.flush()
    db_session.add(UserPlanState(user_id=other.id, selection_epoch=0))
    purchase = PaymentPurchase(
        user_id=other.id,
        status="creating",
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
        first_create_attempt_at=datetime.now(UTC),
    )
    db_session.add(purchase)
    db_session.flush()

    forbidden = client.post(
        f"/api/v1/me/purchases/{purchase.id}/reconcile", headers=auth()
    )
    missing = client.post(
        f"/api/v1/me/purchases/{uuid.uuid4()}/reconcile", headers=auth()
    )
    retry_forbidden = client.post(
        "/api/v1/me/purchases",
        headers=auth(),
        json={"retry_purchase_id": str(purchase.id)},
    )
    retry_missing = client.post(
        "/api/v1/me/purchases",
        headers=auth(),
        json={"retry_purchase_id": str(uuid.uuid4())},
    )

    assert forbidden.status_code == 403
    assert forbidden.json()["error"]["code"] == "ACCESS_DENIED"
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "NOT_FOUND"
    assert retry_forbidden.status_code == 403
    assert retry_forbidden.json()["error"]["code"] == "ACCESS_DENIED"
    assert retry_missing.status_code == 404
    assert retry_missing.json()["error"]["code"] == "NOT_FOUND"
    assert gateway.create_calls == 0


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/v1/me/plan"),
        ("PUT", "/api/v1/me/free-person"),
        ("POST", "/api/v1/me/purchases"),
        ("POST", f"/api/v1/me/purchases/{uuid.uuid4()}/reconcile"),
    ],
)
def test_payment_user_apis_require_authentication(
    payment_api, method: str, path: str
) -> None:
    client, _, _, _ = payment_api

    response = client.request(method, path)

    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store"
