import threading
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.clients.stripe import (
    StripeCheckoutConfig,
    StripeCreateResultUnknownError,
    StripePage,
    StripeRequestError,
    StripeRequestInProgressError,
    StripeServerError,
    StripeUnavailableError,
)
from app.core.exceptions import AppError
from app.db.models import (
    PaymentPurchase,
    Person,
    StripeWebhookEvent,
    User,
    UserPlanState,
)
from app.db.session import SessionLocal
from app.schemas.payments import PurchaseAction, RecordingAccess
from app.services import payments as payment_service
from app.services.payments import (
    build_plan_state,
    calculate_valid_until,
    get_recording_access,
    process_webhook,
    reconcile_purchase,
    reconcile_purchase_for_developer,
    select_free_person,
    start_purchase,
)

NOW = datetime(2026, 10, 6, 3, 0, tzinfo=UTC)


class FakeStripeGateway:
    def __init__(self) -> None:
        self.create_calls = 0
        self.retrieve_calls = 0
        self.create_requests: list[tuple[dict[str, object], str, str]] = []
        self.timeouts: list[float | None] = []
        self.event: dict[str, object] = {}
        self.checkout: dict[str, object] | None = None
        self.session_pages: list[StripePage] = []
        self.event_pages: list[StripePage] = []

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
        self.create_requests.append((params, idempotency_key, api_version))
        purchase_id = params["metadata"]["purchase_id"]
        return {
            "id": "cs_test_created",
            "livemode": False,
            "mode": "payment",
            "amount_total": 500,
            "currency": "jpy",
            "metadata": {"purchase_id": purchase_id},
            "status": "open",
            "payment_status": "unpaid",
            "expires_at": int((NOW + timedelta(hours=1)).timestamp()),
            "url": "https://checkout.stripe.test/session",
        }

    def retrieve_checkout(
        self,
        session_id: str,
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> dict[str, object]:
        self.retrieve_calls += 1
        self.timeouts.append(timeout_seconds)
        assert self.checkout is not None
        return self.checkout

    def list_checkout_sessions(
        self,
        params: dict[str, object],
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> StripePage:
        self.timeouts.append(timeout_seconds)
        if self.session_pages:
            return self.session_pages.pop(0)
        return StripePage(data=[], has_more=False)

    def list_events(
        self,
        params: dict[str, object],
        api_version: str,
        *,
        timeout_seconds: float | None = None,
    ) -> StripePage:
        self.timeouts.append(timeout_seconds)
        if self.event_pages:
            return self.event_pages.pop(0)
        return StripePage(data=[], has_more=False)

    def construct_event(
        self, payload: bytes, signature: str | None
    ) -> dict[str, object]:
        return self.event


class UnknownResultGateway(FakeStripeGateway):
    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.create_calls += 1
        raise StripeUnavailableError()


class UnknownCreateResponseGateway(FakeStripeGateway):
    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.create_calls += 1
        raise StripeCreateResultUnknownError()


class ServerErrorGateway(FakeStripeGateway):
    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.create_calls += 1
        raise StripeServerError()


class PermanentErrorGateway(FakeStripeGateway):
    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.create_calls += 1
        raise StripeRequestError()


class PaidOnCreateGateway(FakeStripeGateway):
    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.create_calls += 1
        purchase_id = params["metadata"]["purchase_id"]
        self.checkout = {
            "id": "cs_test_paid_during_create",
            "livemode": False,
            "mode": "payment",
            "amount_total": 500,
            "currency": "jpy",
            "metadata": {"purchase_id": purchase_id},
            "status": "complete",
            "payment_status": "paid",
            "payment_intent": "pi_test_paid_during_create",
            "line_items": {
                "data": [
                    {"price": {"id": "price_test_500"}, "quantity": 1},
                ]
            },
        }
        self.event_pages = [
            StripePage(
                data=[
                    {
                        "id": "evt_paid_during_create",
                        "created": int(NOW.timestamp()),
                        "data": {
                            "object": {
                                "id": "pi_test_paid_during_create",
                                "metadata": {"purchase_id": purchase_id},
                            }
                        },
                    }
                ],
                has_more=False,
            )
        ]
        return self.checkout


class ConcurrentStripeGateway(FakeStripeGateway):
    def __init__(self, release: threading.Event) -> None:
        super().__init__()
        self.release = release

    def create_checkout(
        self,
        params: dict[str, object],
        idempotency_key: str,
        api_version: str,
    ) -> dict[str, object]:
        self.release.wait(timeout=10)
        return super().create_checkout(params, idempotency_key, api_version)


def create_user_with_persons(
    session: Session, person_count: int = 1
) -> tuple[User, UserPlanState, list[Person]]:
    user = User(firebase_uid=f"payment-test-{uuid.uuid4()}")
    session.add(user)
    session.flush()
    state = UserPlanState(user_id=user.id, selection_epoch=0)
    session.add(state)
    persons = [
        Person(
            user_id=user.id,
            display_name=f"架空本人{index}",
            relationship="other",
        )
        for index in range(person_count)
    ]
    session.add_all(persons)
    session.flush()
    return user, state, persons


def create_purchase(
    session: Session,
    user: User,
    *,
    status: str = "creating",
    first_attempt: datetime | None = NOW,
) -> PaymentPurchase:
    purchase = PaymentPurchase(
        user_id=user.id,
        status=status,
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
        first_create_attempt_at=first_attempt,
    )
    session.add(purchase)
    session.flush()
    return purchase


def full_checkout(purchase: PaymentPurchase, *, amount: int = 500) -> dict[str, object]:
    return {
        "id": "cs_test_paid",
        "livemode": False,
        "mode": "payment",
        "amount_total": amount,
        "currency": "jpy",
        "metadata": {"purchase_id": str(purchase.id)},
        "status": "complete",
        "payment_status": "paid",
        "payment_intent": "pi_test_paid",
        "line_items": {
            "data": [
                {"price": {"id": "price_test_500"}, "quantity": 1},
            ]
        },
    }


def open_checkout(purchase: PaymentPurchase) -> dict[str, object]:
    return {
        "id": purchase.stripe_checkout_session_id or "cs_test_open",
        "livemode": False,
        "mode": "payment",
        "amount_total": 500,
        "currency": "jpy",
        "metadata": {"purchase_id": str(purchase.id)},
        "status": "open",
        "payment_status": "unpaid",
        "line_items": {
            "data": [
                {"price": {"id": "price_test_500"}, "quantity": 1},
            ]
        },
        "url": "https://checkout.stripe.test/existing-session",
    }


def test_plan_state_uses_end_exclusive_boundary(db_session: Session) -> None:
    user, state, persons = create_user_with_persons(db_session, 2)
    paid_at = NOW - timedelta(days=365)
    purchase = create_purchase(db_session, user, status="pending")
    purchase.payment_success_event_id = "evt_boundary"
    purchase.paid_at = paid_at
    purchase.valid_until = NOW
    purchase.fulfilled_at = NOW - timedelta(days=1)
    purchase.status = "fulfilled"
    state.latest_purchase_id = purchase.id
    state.free_person_id = persons[0].id
    state.free_selection_epoch = 0
    db_session.flush()

    plan = build_plan_state(db_session, user.id, now=NOW)

    assert plan.plan == "free"
    assert plan.valid_until == NOW
    assert plan.free_person_id == persons[0].id
    assert plan.can_add_person is False
    assert plan.purchase_action == "create"


def test_select_free_person_is_idempotent_and_cannot_be_changed(
    db_session: Session,
) -> None:
    user, _, persons = create_user_with_persons(db_session, 2)

    first = select_free_person(db_session, user.id, persons[0].id, 0, now=NOW)
    again = select_free_person(db_session, user.id, persons[0].id, 0, now=NOW)

    assert first.free_person_id == persons[0].id
    assert again.free_person_id == persons[0].id
    with pytest.raises(AppError) as exc_info:
        select_free_person(db_session, user.id, persons[1].id, 0, now=NOW)
    assert exc_info.value.code == "FREE_PERSON_ALREADY_SELECTED"


def test_auto_select_free_person_requires_exactly_one_person(
    db_session: Session,
) -> None:
    sole_user, _, sole_persons = create_user_with_persons(db_session)
    multiple_user, multiple_state, multiple_persons = create_user_with_persons(
        db_session, 2
    )

    selected = select_free_person(
        db_session,
        sole_user.id,
        sole_persons[0].id,
        0,
        only_if_sole_person=True,
        now=NOW,
    )

    assert selected.free_person_id == sole_persons[0].id
    with pytest.raises(AppError) as changed:
        select_free_person(
            db_session,
            multiple_user.id,
            multiple_persons[0].id,
            0,
            only_if_sole_person=True,
            now=NOW,
        )
    assert changed.value.code == "PLAN_STATE_CHANGED"
    assert multiple_state.free_person_id is None
    assert multiple_state.free_selection_epoch is None

    explicitly_selected = select_free_person(
        db_session, multiple_user.id, multiple_persons[0].id, 0, now=NOW
    )
    assert explicitly_selected.free_person_id == multiple_persons[0].id


def test_select_free_person_rejects_stale_epoch_paid_plan_and_other_owner(
    db_session: Session,
) -> None:
    user, state, persons = create_user_with_persons(db_session)
    other, _, other_persons = create_user_with_persons(db_session)

    with pytest.raises(AppError) as stale:
        select_free_person(db_session, user.id, persons[0].id, 1, now=NOW)
    assert stale.value.code == "PLAN_STATE_CHANGED"

    with pytest.raises(AppError) as forbidden:
        select_free_person(db_session, user.id, other_persons[0].id, 1, now=NOW)
    assert forbidden.value.code == "ACCESS_DENIED"

    with pytest.raises(AppError) as missing:
        select_free_person(db_session, user.id, uuid.uuid4(), 1, now=NOW)
    assert missing.value.code == "NOT_FOUND"

    state = db_session.get(UserPlanState, user.id)
    assert state is not None
    purchase = create_purchase(db_session, user, status="pending")
    purchase.status = "fulfilled"
    purchase.payment_success_event_id = "evt_active_plan"
    purchase.paid_at = NOW - timedelta(days=1)
    purchase.valid_until = NOW + timedelta(days=364)
    purchase.fulfilled_at = NOW - timedelta(days=1)
    state.latest_purchase_id = purchase.id
    db_session.flush()

    with pytest.raises(AppError) as active:
        select_free_person(db_session, user.id, persons[0].id, 0, now=NOW)
    assert active.value.code == "PLAN_STATE_CHANGED"
    assert other.id != user.id


def test_recording_access_distinguishes_unselected_and_other_person(
    db_session: Session,
) -> None:
    user, state, persons = create_user_with_persons(db_session, 2)

    assert (
        get_recording_access(db_session, user.id, persons[0].id, now=NOW)
        == RecordingAccess.SELECT_FREE_PERSON
    )
    state.free_person_id = persons[0].id
    state.free_selection_epoch = 0
    db_session.flush()
    assert (
        get_recording_access(db_session, user.id, persons[0].id, now=NOW)
        == RecordingAccess.ALLOWED
    )
    assert (
        get_recording_access(db_session, user.id, persons[1].id, now=NOW)
        == RecordingAccess.FAMILY_PLAN_REQUIRED
    )


def test_start_purchase_saves_fixed_checkout_contract(db_session: Session) -> None:
    user, _, _ = create_user_with_persons(db_session)
    gateway = FakeStripeGateway()

    result = start_purchase(db_session, user.id, gateway, now=NOW)

    purchase = db_session.get(PaymentPurchase, result.response.purchase_id)
    assert result.created is True
    assert gateway.create_calls == 1
    assert purchase is not None
    assert purchase.status == "open"
    assert purchase.amount == 500
    assert purchase.currency == "jpy"
    assert purchase.first_create_attempt_at == NOW
    assert purchase.checkout_request_params == {
        "mode": "payment",
        "line_items": [{"price": "price_test_500", "quantity": 1}],
        "payment_method_types": ["card"],
        "automatic_tax": {"enabled": False},
        "allow_promotion_codes": False,
        "locale": "ja",
        "success_url": "https://example.test/plan",
        "cancel_url": "https://example.test/plan",
        "metadata": {"purchase_id": str(purchase.id)},
        "payment_intent_data": {"metadata": {"purchase_id": str(purchase.id)}},
    }


def test_start_purchase_rejects_user_without_person_before_stripe(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session, 0)
    gateway = FakeStripeGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(db_session, user.id, gateway, now=NOW)

    assert exc_info.value.code == "PERSON_REGISTRATION_REQUIRED"
    assert gateway.create_calls == 0


def test_unknown_checkout_result_keeps_creating_for_reconciliation(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    gateway = UnknownResultGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(db_session, user.id, gateway, now=NOW)

    purchase = db_session.scalar(
        select(PaymentPurchase).where(PaymentPurchase.user_id == user.id)
    )
    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert purchase is not None and purchase.status == "creating"


def test_checkout_response_conversion_failure_keeps_creating(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    gateway = UnknownCreateResponseGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(db_session, user.id, gateway, now=NOW)

    purchase = db_session.scalar(
        select(PaymentPurchase).where(PaymentPurchase.user_id == user.id)
    )
    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert purchase is not None and purchase.status == "creating"


def test_initial_checkout_server_error_keeps_creating(db_session: Session) -> None:
    user, _, _ = create_user_with_persons(db_session)
    gateway = ServerErrorGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(db_session, user.id, gateway, now=NOW)

    purchase = db_session.scalar(
        select(PaymentPurchase).where(PaymentPurchase.user_id == user.id)
    )
    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert purchase is not None and purchase.status == "creating"


def test_permanent_checkout_error_marks_purchase_failed(db_session: Session) -> None:
    user, _, _ = create_user_with_persons(db_session)
    gateway = PermanentErrorGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(db_session, user.id, gateway, now=NOW)

    purchase = db_session.scalar(
        select(PaymentPurchase).where(PaymentPurchase.user_id == user.id)
    )
    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert purchase is not None and purchase.status == "failed"


def test_purchase_returns_family_active_when_reconciliation_fulfills_payment(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    gateway = PaidOnCreateGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(db_session, user.id, gateway, now=NOW)

    purchase = db_session.scalar(
        select(PaymentPurchase).where(PaymentPurchase.user_id == user.id)
    )
    db_session.refresh(state)
    assert exc_info.value.code == "FAMILY_PLAN_ACTIVE"
    assert purchase is not None and purchase.status == "fulfilled"
    assert state.latest_purchase_id == purchase.id
    assert state.selection_epoch == 1


def test_manual_creation_retry_reuses_stored_request_and_identifiers(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    first_attempt = NOW - timedelta(hours=1)
    purchase = create_purchase(db_session, user, first_attempt=first_attempt)
    purchase.checkout_request_params = {
        "mode": "payment",
        "metadata": {"purchase_id": str(purchase.id)},
    }
    original_params = dict(purchase.checkout_request_params)
    original_key = purchase.stripe_idempotency_key
    original_version = purchase.stripe_api_version
    gateway = FakeStripeGateway()

    result = start_purchase(
        db_session,
        user.id,
        gateway,
        retry_purchase_id=purchase.id,
        now=NOW,
    )

    db_session.refresh(purchase)
    assert result.created is False
    assert result.response.purchase_id == purchase.id
    assert gateway.create_requests == [
        (original_params, original_key, original_version)
    ]
    assert purchase.first_create_attempt_at == first_attempt


def test_manual_creation_retry_resumes_open_purchase(db_session: Session) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="open")
    purchase.stripe_checkout_session_id = "cs_test_existing"
    gateway = FakeStripeGateway()
    gateway.checkout = open_checkout(purchase)

    result = start_purchase(
        db_session,
        user.id,
        gateway,
        retry_purchase_id=purchase.id,
        now=NOW,
    )

    assert result.created is False
    assert result.response.purchase_id == purchase.id
    assert gateway.create_calls == 0
    assert gateway.retrieve_calls == 1


def test_manual_creation_retry_does_not_replace_expired_checkout(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="open")
    purchase.stripe_checkout_session_id = "cs_test_manual_retry_expired"
    gateway = FakeStripeGateway()
    gateway.checkout = open_checkout(purchase) | {
        "status": "expired",
        "url": None,
    }

    with pytest.raises(AppError) as exc_info:
        start_purchase(
            db_session,
            user.id,
            gateway,
            retry_purchase_id=purchase.id,
            now=NOW,
        )

    db_session.refresh(purchase)
    count = db_session.scalar(
        select(func.count())
        .select_from(PaymentPurchase)
        .where(PaymentPurchase.user_id == user.id)
    )
    assert exc_info.value.code == "PLAN_STATE_CHANGED"
    assert purchase.status == "expired"
    assert count == 1
    assert gateway.create_calls == 0


def test_expired_open_purchase_is_closed_before_new_purchase(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    old_purchase = create_purchase(db_session, user, status="open")
    old_purchase.stripe_checkout_session_id = "cs_test_expired_for_restart"
    gateway = FakeStripeGateway()
    gateway.checkout = open_checkout(old_purchase) | {
        "status": "expired",
        "url": None,
    }

    result = start_purchase(db_session, user.id, gateway, now=NOW)

    db_session.refresh(old_purchase)
    assert old_purchase.status == "expired"
    assert result.created is True
    assert result.response.purchase_id != old_purchase.id
    assert gateway.retrieve_calls == 1
    assert gateway.create_calls == 1


@pytest.mark.parametrize("status", ["pending", "review_required"])
def test_manual_creation_retry_rejects_result_waiting_statuses(
    db_session: Session, status: str
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status=status)
    gateway = FakeStripeGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(
            db_session,
            user.id,
            gateway,
            retry_purchase_id=purchase.id,
            now=NOW,
        )

    assert exc_info.value.code == "PURCHASE_PENDING"
    assert gateway.create_calls == 0


@pytest.mark.parametrize("status", ["expired", "failed"])
def test_manual_creation_retry_rejects_ended_statuses(
    db_session: Session, status: str
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status=status)
    gateway = FakeStripeGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(
            db_session,
            user.id,
            gateway,
            retry_purchase_id=purchase.id,
            now=NOW,
        )

    assert exc_info.value.code == "PLAN_STATE_CHANGED"
    assert gateway.create_calls == 0


def test_manual_creation_retry_at_23_hours_moves_to_review(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(
        db_session, user, first_attempt=NOW - timedelta(hours=23)
    )
    gateway = FakeStripeGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(
            db_session,
            user.id,
            gateway,
            retry_purchase_id=purchase.id,
            now=NOW,
        )

    db_session.refresh(purchase)
    assert exc_info.value.code == "PURCHASE_PENDING"
    assert purchase.status == "review_required"
    assert gateway.create_calls == 0


def test_manual_creation_retry_server_error_moves_to_review(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, first_attempt=NOW - timedelta(hours=1))
    gateway = ServerErrorGateway()

    with pytest.raises(AppError) as exc_info:
        start_purchase(
            db_session,
            user.id,
            gateway,
            retry_purchase_id=purchase.id,
            now=NOW,
        )

    db_session.refresh(purchase)
    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert purchase.status == "review_required"
    assert purchase.review_reason == "creation_retry_server_error"


def test_reconcile_offers_retry_only_within_23_hours(db_session: Session) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(
        db_session, user, first_attempt=NOW - timedelta(hours=22)
    )
    gateway = FakeStripeGateway()

    plan = reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    assert plan.purchase_status == "creating"
    assert plan.purchase_action == PurchaseAction.RETRY_CREATION
    assert gateway.create_calls == 0


def test_reconcile_does_not_release_review_required_purchase(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    gateway = FakeStripeGateway()

    plan = reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert plan.purchase_status == "review_required"
    assert purchase.status == "review_required"
    assert state.selection_epoch == 0
    assert gateway.retrieve_calls == 0
    assert gateway.timeouts == []


def test_reconcile_does_not_move_pending_purchase_back_to_open(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    purchase.stripe_checkout_session_id = "cs_test_stale_open"
    gateway = FakeStripeGateway()
    gateway.checkout = open_checkout(purchase)

    plan = reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    assert plan.purchase_status == "pending"
    assert purchase.status == "pending"


def test_developer_reconciliation_can_fulfill_verified_review_purchase(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    purchase.review_reason = "webhook_purchase_mismatch"
    purchase.stripe_checkout_session_id = "cs_test_paid"
    purchase.stripe_payment_intent_id = "pi_test_paid"
    event = StripeWebhookEvent(
        event_id="evt_developer_recovery",
        event_type="payment_intent.succeeded",
        stripe_object_id="pi_test_paid",
        purchase_id=purchase.id,
        event_created_at=NOW - timedelta(minutes=5),
        processed_at=NOW - timedelta(minutes=1),
    )
    db_session.add(event)
    db_session.flush()
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)

    plan = reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert plan.plan == "family"
    assert purchase.status == "fulfilled"
    assert purchase.payment_success_event_id == event.event_id
    assert purchase.paid_at == event.event_created_at
    assert purchase.review_reason is None
    assert state.latest_purchase_id == purchase.id
    assert state.selection_epoch == 1

    with pytest.raises(AppError) as exc_info:
        reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    db_session.refresh(state)
    assert exc_info.value.code == "PLAN_STATE_CHANGED"
    assert state.selection_epoch == 1


def test_developer_reconciliation_keeps_mismatch_in_review(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    purchase.review_reason = "original_review_reason"
    purchase.stripe_checkout_session_id = "cs_test_paid"
    db_session.flush()
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase, amount=999)

    plan = reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert plan.purchase_status == "review_required"
    assert purchase.status == "review_required"
    assert purchase.review_reason == "original_review_reason"
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0


def test_developer_reconciliation_restores_review_when_evidence_is_incomplete(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    purchase.review_reason = "original_review_reason"
    purchase.stripe_checkout_session_id = "cs_test_paid"
    db_session.flush()
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)

    plan = reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert plan.purchase_status == "review_required"
    assert purchase.status == "review_required"
    assert purchase.review_reason == "original_review_reason"
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0


def test_developer_reconciliation_preserves_review_on_event_request_error(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    purchase.review_reason = "original_review_reason"
    purchase.stripe_checkout_session_id = "cs_test_paid"
    db_session.flush()

    class EventRequestErrorGateway(FakeStripeGateway):
        def list_events(
            self,
            params: dict[str, object],
            api_version: str,
            *,
            timeout_seconds: float | None = None,
        ) -> StripePage:
            raise StripeRequestError()

    gateway = EventRequestErrorGateway()
    gateway.checkout = full_checkout(purchase)

    plan = reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert plan.purchase_status == "review_required"
    assert purchase.status == "review_required"
    assert purchase.review_reason == "original_review_reason"
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0


def test_developer_reconciliation_preserves_review_on_unexpected_event_error(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    purchase.review_reason = "original_review_reason"
    purchase.stripe_checkout_session_id = "cs_test_paid"
    db_session.flush()

    class UnexpectedEventErrorGateway(FakeStripeGateway):
        def list_events(
            self,
            params: dict[str, object],
            api_version: str,
            *,
            timeout_seconds: float | None = None,
        ) -> StripePage:
            raise RuntimeError("unexpected fixture error")

    gateway = UnexpectedEventErrorGateway()
    gateway.checkout = full_checkout(purchase)

    with pytest.raises(RuntimeError):
        reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    db_session.expire_all()
    stored_purchase = db_session.get(PaymentPurchase, purchase.id)
    stored_state = db_session.get(UserPlanState, state.user_id)
    assert stored_purchase is not None
    assert stored_state is not None
    assert stored_purchase.status == "review_required"
    assert stored_purchase.review_reason == "original_review_reason"
    assert stored_state.latest_purchase_id is None
    assert stored_state.selection_epoch == 0


def test_developer_reconciliation_rejects_non_review_purchase(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    gateway = FakeStripeGateway()

    with pytest.raises(AppError) as exc_info:
        reconcile_purchase_for_developer(db_session, purchase.id, gateway, now=NOW)

    assert exc_info.value.code == "PLAN_STATE_CHANGED"
    assert gateway.retrieve_calls == 0


def test_reconcile_locks_purchase_before_upserting_success_event(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    purchase.stripe_checkout_session_id = "cs_test_paid"
    purchase.stripe_payment_intent_id = "pi_test_paid"
    db_session.add(
        StripeWebhookEvent(
            event_id="evt_lock_order_reconcile",
            event_type="payment_intent.succeeded",
            stripe_object_id="pi_test_paid",
            purchase_id=purchase.id,
            event_created_at=NOW,
        )
    )
    db_session.flush()
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)
    operations: list[str] = []
    original_lock = payment_service._lock_plan_and_purchase
    original_upsert = payment_service._upsert_event

    def traced_lock(
        session: Session, purchase_id: uuid.UUID
    ) -> tuple[UserPlanState, PaymentPurchase]:
        operations.append("lock")
        return original_lock(session, purchase_id)

    def traced_upsert(
        session: Session,
        event_id: str,
        event_type: str,
        object_id: str,
        purchase_id: uuid.UUID,
        event_created_at: datetime,
    ) -> StripeWebhookEvent:
        operations.append("upsert")
        return original_upsert(
            session,
            event_id,
            event_type,
            object_id,
            purchase_id,
            event_created_at,
        )

    monkeypatch.setattr(payment_service, "_lock_plan_and_purchase", traced_lock)
    monkeypatch.setattr(payment_service, "_upsert_event", traced_upsert)

    reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    assert operations == ["lock", "lock", "upsert"]


def test_reconcile_uses_one_budget_for_checkout_and_event_search(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    checkout = full_checkout(purchase)
    clock = [100.0]

    class BudgetGateway(FakeStripeGateway):
        def list_checkout_sessions(
            self,
            params: dict[str, object],
            api_version: str,
            *,
            timeout_seconds: float | None = None,
        ) -> StripePage:
            self.timeouts.append(timeout_seconds)
            clock[0] += 6.0
            return StripePage(data=[checkout], has_more=False)

        def list_events(
            self,
            params: dict[str, object],
            api_version: str,
            *,
            timeout_seconds: float | None = None,
        ) -> StripePage:
            self.timeouts.append(timeout_seconds)
            return StripePage(data=[], has_more=False)

    gateway = BudgetGateway()
    monkeypatch.setattr(payment_service, "monotonic", lambda: clock[0])

    reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    assert gateway.timeouts == [pytest.approx(10.0), pytest.approx(4.0)]


def test_reconcile_stops_checkout_search_after_three_pages(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="creating")

    class ThreePageGateway(FakeStripeGateway):
        def __init__(self) -> None:
            super().__init__()
            self.list_calls = 0

        def list_checkout_sessions(
            self,
            params: dict[str, object],
            api_version: str,
            *,
            timeout_seconds: float | None = None,
        ) -> StripePage:
            self.list_calls += 1
            return StripePage(
                data=[
                    {
                        "id": f"cs_unrelated_{self.list_calls}",
                        "metadata": {"purchase_id": str(uuid.uuid4())},
                    }
                ],
                has_more=True,
            )

    gateway = ThreePageGateway()

    plan = reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    assert gateway.list_calls == 3
    assert plan.purchase_action == "retry_creation"


def test_reconcile_moves_unrecoverable_30_day_event_to_review(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(
        db_session,
        user,
        status="pending",
        first_attempt=NOW - timedelta(days=31),
    )
    purchase.created_at = NOW - timedelta(days=31)
    purchase.stripe_checkout_session_id = "cs_test_paid"
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)

    plan = reconcile_purchase(db_session, user.id, purchase.id, gateway, now=NOW)

    db_session.refresh(purchase)
    assert plan.purchase_status == "review_required"
    assert purchase.status == "review_required"
    assert purchase.review_reason == "success_event_retention_window_expired"


def test_webhook_uses_payment_intent_event_created_and_is_idempotent(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)
    paid_at = NOW - timedelta(minutes=7)
    gateway.event = {
        "id": "evt_payment_succeeded",
        "type": "payment_intent.succeeded",
        "created": int(paid_at.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    gateway.session_pages = [StripePage(data=[gateway.checkout], has_more=False)]

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)
    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)
    gateway.event = {
        "id": "evt_payment_succeeded_later_delivery",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    gateway.session_pages = [StripePage(data=[gateway.checkout], has_more=False)]
    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    event = db_session.get(StripeWebhookEvent, "evt_payment_succeeded")
    later_event = db_session.get(
        StripeWebhookEvent, "evt_payment_succeeded_later_delivery"
    )
    assert purchase.status == "fulfilled"
    assert purchase.paid_at == paid_at
    assert purchase.valid_until == calculate_valid_until(paid_at)
    assert state.latest_purchase_id == purchase.id
    assert state.selection_epoch == 1
    assert event is not None and event.processed_at == NOW
    assert later_event is not None and later_event.processed_at == NOW


def test_checkout_completed_then_payment_succeeded_fulfills_once(
    db_session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="open")
    purchase.stripe_checkout_session_id = "cs_test_paid"
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)
    gateway.event = {
        "id": "evt_checkout_completed_first",
        "type": "checkout.session.completed",
        "created": int((NOW - timedelta(minutes=1)).timestamp()),
        "data": {
            "object": {
                "id": "cs_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }

    with caplog.at_level("INFO", logger="app.services.payments"):
        process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert purchase.status == "pending"
    assert state.selection_epoch == 0

    gateway.event = {
        "id": "evt_payment_succeeded_after_completed",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    with caplog.at_level("INFO", logger="app.services.payments"):
        process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert purchase.status == "fulfilled"
    assert state.selection_epoch == 1
    assert "https://checkout.stripe.test" not in caplog.text
    assert "whsec_" not in caplog.text


def test_payment_succeeded_then_checkout_completed_fulfills_once(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="open")
    purchase.stripe_checkout_session_id = "cs_test_paid"
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)
    paid_at = NOW - timedelta(minutes=1)
    gateway.event = {
        "id": "evt_payment_succeeded_first",
        "type": "payment_intent.succeeded",
        "created": int(paid_at.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    gateway.event = {
        "id": "evt_checkout_completed_after_payment",
        "type": "checkout.session.completed",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "cs_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    payment_event = db_session.get(StripeWebhookEvent, "evt_payment_succeeded_first")
    checkout_event = db_session.get(
        StripeWebhookEvent, "evt_checkout_completed_after_payment"
    )
    assert purchase.status == "fulfilled"
    assert purchase.payment_success_event_id == "evt_payment_succeeded_first"
    assert purchase.paid_at == paid_at
    assert purchase.valid_until == calculate_valid_until(paid_at)
    assert state.selection_epoch == 1
    assert payment_event is not None and payment_event.processed_at == NOW
    assert checkout_event is not None and checkout_event.processed_at == NOW


def test_webhook_for_unknown_purchase_is_logged_without_payload(
    db_session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    gateway = FakeStripeGateway()
    gateway.event = {
        "id": "evt_unknown_purchase",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_unknown_purchase",
                "metadata": {"purchase_id": str(uuid.uuid4())},
            }
        },
    }

    with caplog.at_level("INFO", logger="app.services.payments"):
        process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    assert "event_id=evt_unknown_purchase" in caplog.text
    assert "event_type=payment_intent.succeeded" in caplog.text
    assert "result=purchase_not_found" in caplog.text
    assert "pi_unknown_purchase" not in caplog.text


def test_checkout_expired_event_closes_open_purchase(db_session: Session) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="open")
    purchase.stripe_checkout_session_id = "cs_test_expired"
    gateway = FakeStripeGateway()
    gateway.checkout = open_checkout(purchase) | {
        "status": "expired",
        "url": None,
    }
    gateway.event = {
        "id": "evt_checkout_expired_open",
        "type": "checkout.session.expired",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "cs_test_expired",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    event = db_session.get(StripeWebhookEvent, "evt_checkout_expired_open")
    assert purchase.status == "expired"
    assert event is not None and event.processed_at == NOW


def test_webhook_mismatch_is_quarantined_without_entitlement(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase, amount=999)
    gateway.event = {
        "id": "evt_wrong_amount",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    gateway.session_pages = [StripePage(data=[gateway.checkout], has_more=False)]

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert purchase.status == "review_required"
    assert purchase.paid_at is None
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0


@pytest.mark.parametrize(
    "mismatch",
    ["currency", "price", "quantity", "metadata", "livemode", "mode", "payment_intent"],
)
def test_webhook_contract_mismatches_are_quarantined(
    db_session: Session, mismatch: str
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    checkout = full_checkout(purchase)
    if mismatch == "currency":
        checkout["currency"] = "usd"
    elif mismatch == "price":
        checkout["line_items"]["data"][0]["price"]["id"] = "price_other"
    elif mismatch == "quantity":
        checkout["line_items"]["data"][0]["quantity"] = 2
    elif mismatch == "metadata":
        purchase.stripe_checkout_session_id = "cs_test_paid"
        checkout["metadata"] = {"purchase_id": str(uuid.uuid4())}
    elif mismatch == "livemode":
        checkout["livemode"] = True
    elif mismatch == "mode":
        checkout["mode"] = "subscription"
    else:
        purchase.stripe_payment_intent_id = "pi_expected"
    gateway = FakeStripeGateway()
    gateway.checkout = checkout
    gateway.event = {
        "id": f"evt_mismatch_{mismatch}",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    gateway.session_pages = [StripePage(data=[checkout], has_more=False)]

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert purchase.status == "review_required"
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0


@pytest.mark.parametrize("failure", [StripeUnavailableError, StripeRequestError])
def test_webhook_lookup_failure_locks_purchase_before_upserting_event(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    failure: type[Exception],
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    purchase.stripe_checkout_session_id = "cs_test_lookup_failure"

    class LookupFailureGateway(FakeStripeGateway):
        def retrieve_checkout(
            self,
            session_id: str,
            api_version: str,
            *,
            timeout_seconds: float | None = None,
        ) -> dict[str, object]:
            raise failure()

    gateway = LookupFailureGateway()
    gateway.event = {
        "id": f"evt_lock_order_{failure.__name__}",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_lookup_failure",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    operations: list[str] = []
    original_lock = payment_service._lock_plan_and_purchase
    original_upsert = payment_service._upsert_event

    def traced_lock(
        session: Session, purchase_id: uuid.UUID
    ) -> tuple[UserPlanState, PaymentPurchase]:
        operations.append("lock")
        return original_lock(session, purchase_id)

    def traced_upsert(
        session: Session,
        event_id: str,
        event_type: str,
        object_id: str,
        purchase_id: uuid.UUID,
        event_created_at: datetime,
    ) -> StripeWebhookEvent:
        operations.append("upsert")
        return original_upsert(
            session,
            event_id,
            event_type,
            object_id,
            purchase_id,
            event_created_at,
        )

    monkeypatch.setattr(payment_service, "_lock_plan_and_purchase", traced_lock)
    monkeypatch.setattr(payment_service, "_upsert_event", traced_upsert)

    with pytest.raises(AppError) as exc_info:
        process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert operations == ["lock", "upsert"]


def test_webhook_missing_session_remains_unprocessed_and_recovers_on_resend(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="pending")
    gateway = FakeStripeGateway()
    paid_at = NOW - timedelta(minutes=3)
    gateway.event = {
        "id": "evt_retry_after_session_lookup",
        "type": "payment_intent.succeeded",
        "created": int(paid_at.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }

    with pytest.raises(AppError) as exc_info:
        process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    event = db_session.get(StripeWebhookEvent, "evt_retry_after_session_lookup")
    assert exc_info.value.code == "PAYMENT_STATUS_UNAVAILABLE"
    assert event is not None and event.processed_at is None
    assert purchase.status == "pending"

    gateway.checkout = full_checkout(purchase)
    gateway.session_pages = [StripePage(data=[gateway.checkout], has_more=False)]
    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    db_session.refresh(event)
    assert purchase.status == "fulfilled"
    assert state.selection_epoch == 1
    assert event.processed_at == NOW


def test_success_event_does_not_fulfill_expired_purchase(
    db_session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="expired")
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(purchase)
    gateway.event = {
        "id": "evt_expired_purchase_success",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }
    gateway.session_pages = [StripePage(data=[gateway.checkout], has_more=False)]

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    db_session.refresh(state)
    assert purchase.status == "expired"
    assert purchase.review_reason == "payment_intent_mismatch"
    assert purchase.paid_at is None
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0
    assert "result=payment_intent_mismatch" in caplog.text


def test_expired_purchase_anomaly_does_not_conflict_with_new_purchase(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    expired = create_purchase(db_session, user, status="expired")
    expired.stripe_checkout_session_id = "cs_test_old_expired"
    current = create_purchase(db_session, user, status="creating")
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(expired, amount=999) | {
        "id": "cs_test_old_expired"
    }
    gateway.event = {
        "id": "evt_old_expired_mismatch",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(expired.id)},
            }
        },
    }

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(expired)
    db_session.refresh(current)
    assert expired.status == "expired"
    assert expired.review_reason == "webhook_purchase_mismatch"
    assert current.status == "creating"


def test_expired_purchase_success_does_not_conflict_with_new_purchase(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    expired = create_purchase(db_session, user, status="expired")
    expired.stripe_checkout_session_id = "cs_test_old_expired_paid"
    expired.stripe_payment_intent_id = "pi_test_paid"
    current = create_purchase(db_session, user, status="creating")
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(expired) | {"id": "cs_test_old_expired_paid"}
    gateway.event = {
        "id": "evt_old_expired_success",
        "type": "payment_intent.succeeded",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(expired.id)},
            }
        },
    }

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(expired)
    db_session.refresh(current)
    db_session.refresh(state)
    assert expired.status == "expired"
    assert expired.review_reason == "success_event_for_ineligible_status"
    assert current.status == "creating"
    assert state.latest_purchase_id is None
    assert state.selection_epoch == 0


def test_expired_event_does_not_roll_back_review_required_purchase(
    db_session: Session,
) -> None:
    user, _, _ = create_user_with_persons(db_session)
    purchase = create_purchase(db_session, user, status="review_required")
    purchase.stripe_checkout_session_id = "cs_test_expired"
    gateway = FakeStripeGateway()
    gateway.checkout = open_checkout(purchase) | {
        "status": "expired",
        "url": None,
    }
    gateway.event = {
        "id": "evt_checkout_expired_review",
        "type": "checkout.session.expired",
        "created": int(NOW.timestamp()),
        "data": {
            "object": {
                "id": "cs_test_expired",
                "metadata": {"purchase_id": str(purchase.id)},
            }
        },
    }

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(purchase)
    assert purchase.status == "review_required"


def test_older_purchase_cannot_replace_newer_fulfilled_purchase(
    db_session: Session,
) -> None:
    user, state, _ = create_user_with_persons(db_session)
    older = create_purchase(db_session, user, status="expired")
    older.created_at = NOW - timedelta(days=3)
    newer = create_purchase(db_session, user, status="pending")
    newer.created_at = NOW - timedelta(days=2)
    newer.status = "fulfilled"
    newer.payment_success_event_id = "evt_newer"
    newer.paid_at = NOW - timedelta(days=2)
    newer.valid_until = NOW - timedelta(days=1)
    newer.fulfilled_at = NOW - timedelta(days=2)
    state.latest_purchase_id = newer.id
    db_session.flush()
    older.status = "pending"
    db_session.flush()
    gateway = FakeStripeGateway()
    gateway.checkout = full_checkout(older)
    gateway.event = {
        "id": "evt_older_late_success",
        "type": "payment_intent.succeeded",
        "created": int((NOW - timedelta(days=3)).timestamp()),
        "data": {
            "object": {
                "id": "pi_test_paid",
                "metadata": {"purchase_id": str(older.id)},
            }
        },
    }
    gateway.session_pages = [StripePage(data=[gateway.checkout], has_more=False)]

    process_webhook(db_session, gateway, b"signed", "signature", now=NOW)

    db_session.refresh(older)
    db_session.refresh(state)
    assert older.status == "review_required"
    assert older.review_reason == "newer_fulfilled_purchase"
    assert state.latest_purchase_id == newer.id
    assert state.selection_epoch == 0


def test_japanese_calendar_year_handles_february_29() -> None:
    paid_at = datetime(2024, 2, 28, 15, 30, tzinfo=UTC)  # 2024-02-29 00:30 JST

    assert calculate_valid_until(paid_at) == datetime(2025, 2, 27, 15, 30, tzinfo=UTC)


def test_concurrent_free_person_selection_keeps_first_choice() -> None:
    with SessionLocal() as setup:
        user, _, persons = create_user_with_persons(setup, 2)
        user_id = user.id
        person_ids = [person.id for person in persons]
        setup.commit()

    barrier = threading.Barrier(2)
    successes: list[uuid.UUID] = []
    errors: list[str] = []
    lock = threading.Lock()

    def run(person_id: uuid.UUID) -> None:
        with SessionLocal() as worker:
            barrier.wait(timeout=10)
            try:
                result = select_free_person(worker, user_id, person_id, 0, now=NOW)
                worker.commit()
                assert result.free_person_id is not None
                with lock:
                    successes.append(result.free_person_id)
            except AppError as exc:
                worker.rollback()
                with lock:
                    errors.append(exc.code.value)

    threads = [
        threading.Thread(target=run, args=(person_id,)) for person_id in person_ids
    ]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        with SessionLocal() as check:
            state = check.get(UserPlanState, user_id)
            assert state is not None
            selected = state.free_person_id
        assert len(successes) == 1
        assert errors == ["FREE_PERSON_ALREADY_SELECTED"]
        assert selected == successes[0]
    finally:
        with SessionLocal() as cleanup:
            cleanup.execute(
                delete(UserPlanState).where(UserPlanState.user_id == user_id)
            )
            cleanup.execute(delete(Person).where(Person.user_id == user_id))
            cleanup.execute(delete(User).where(User.id == user_id))
            cleanup.commit()


def test_concurrent_purchase_requests_create_only_one_purchase() -> None:
    with SessionLocal() as setup:
        user, _, _ = create_user_with_persons(setup)
        user_id = user.id
        setup.commit()

    barrier = threading.Barrier(2)
    release = threading.Event()
    gateway = ConcurrentStripeGateway(release)
    purchase_ids: list[uuid.UUID] = []
    errors: list[str] = []
    lock = threading.Lock()

    def run() -> None:
        with SessionLocal() as worker:
            barrier.wait(timeout=10)
            try:
                result = start_purchase(worker, user_id, gateway, now=NOW)
                with lock:
                    purchase_ids.append(result.response.purchase_id)
            except AppError as exc:
                with lock:
                    errors.append(exc.code.value)
            finally:
                release.set()

    threads = [threading.Thread(target=run) for _ in range(2)]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        with SessionLocal() as check:
            count = check.scalar(
                select(func.count())
                .select_from(PaymentPurchase)
                .where(PaymentPurchase.user_id == user_id)
            )
            purchase_id = check.scalar(
                select(PaymentPurchase.id).where(PaymentPurchase.user_id == user_id)
            )
        assert count == 1
        assert gateway.create_calls == 1
        assert purchase_ids == [purchase_id]
        assert errors == ["PURCHASE_PENDING"]
    finally:
        with SessionLocal() as cleanup:
            cleanup.execute(
                delete(PaymentPurchase).where(PaymentPurchase.user_id == user_id)
            )
            cleanup.execute(
                delete(UserPlanState).where(UserPlanState.user_id == user_id)
            )
            cleanup.execute(delete(Person).where(Person.user_id == user_id))
            cleanup.execute(delete(User).where(User.id == user_id))
            cleanup.commit()


def test_concurrent_manual_creation_retry_uses_same_purchase_and_key() -> None:
    with SessionLocal() as setup:
        user, _, _ = create_user_with_persons(setup)
        purchase = create_purchase(setup, user, first_attempt=NOW - timedelta(hours=1))
        purchase.checkout_request_params = {
            "mode": "payment",
            "metadata": {"purchase_id": str(purchase.id)},
        }
        user_id = user.id
        purchase_id = purchase.id
        expected_key = purchase.stripe_idempotency_key
        expected_params = dict(purchase.checkout_request_params)
        expected_version = purchase.stripe_api_version
        setup.commit()

    class ConcurrentRetryGateway(FakeStripeGateway):
        def __init__(self) -> None:
            super().__init__()
            self.barrier = threading.Barrier(2)
            self.call_lock = threading.Lock()

        def create_checkout(
            self,
            params: dict[str, object],
            idempotency_key: str,
            api_version: str,
        ) -> dict[str, object]:
            with self.call_lock:
                call_index = self.create_calls
                self.create_calls += 1
                self.create_requests.append((params, idempotency_key, api_version))
            self.barrier.wait(timeout=10)
            if call_index == 1:
                raise StripeRequestInProgressError()
            return {
                "id": "cs_test_concurrent_retry",
                "livemode": False,
                "mode": "payment",
                "amount_total": 500,
                "currency": "jpy",
                "metadata": {"purchase_id": str(purchase_id)},
                "status": "open",
                "payment_status": "unpaid",
                "url": "https://checkout.stripe.test/concurrent-retry",
            }

    gateway = ConcurrentRetryGateway()
    successes: list[uuid.UUID] = []
    errors: list[str] = []
    result_lock = threading.Lock()

    def run() -> None:
        with SessionLocal() as worker:
            try:
                result = start_purchase(
                    worker,
                    user_id,
                    gateway,
                    retry_purchase_id=purchase_id,
                    now=NOW,
                )
                with result_lock:
                    successes.append(result.response.purchase_id)
            except AppError as exc:
                with result_lock:
                    errors.append(exc.code.value)

    threads = [threading.Thread(target=run) for _ in range(2)]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        with SessionLocal() as check:
            saved = check.get(PaymentPurchase, purchase_id)
            assert saved is not None
            assert saved.status == "open"
        assert successes == [purchase_id]
        assert errors == ["PURCHASE_PENDING"]
        assert gateway.create_calls == 2
        assert gateway.create_requests == [
            (expected_params, expected_key, expected_version),
            (expected_params, expected_key, expected_version),
        ]
    finally:
        with SessionLocal() as cleanup:
            cleanup.execute(
                delete(PaymentPurchase).where(PaymentPurchase.user_id == user_id)
            )
            cleanup.execute(
                delete(UserPlanState).where(UserPlanState.user_id == user_id)
            )
            cleanup.execute(delete(Person).where(Person.user_id == user_id))
            cleanup.execute(delete(User).where(User.id == user_id))
            cleanup.commit()
