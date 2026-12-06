"""Payment, plan-state, and entitlement business logic (API 17.2 / DB 16.2)."""

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from time import monotonic
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.clients.stripe import (
    StripeConfigError,
    StripeGateway,
    StripePage,
    StripeRequestError,
    StripeRequestInProgressError,
    StripeServerError,
    StripeSignatureError,
    StripeUnavailableError,
)
from app.core.exceptions import AppError, ErrorCode
from app.db.models import (
    PaymentPurchase,
    Person,
    StripeWebhookEvent,
    User,
    UserPlanState,
)
from app.schemas.payments import (
    PlanName,
    PlanStateResponse,
    PurchaseAction,
    PurchaseResponse,
    PurchaseStatus,
    RecordingAccess,
)

AMOUNT = 500
CURRENCY = "jpy"
IN_PROGRESS_STATUSES = ("creating", "open", "pending", "review_required")
SUPPORTED_EVENTS = frozenset(
    {
        "checkout.session.completed",
        "payment_intent.succeeded",
        "checkout.session.expired",
    }
)
RETRY_CREATION_LIMIT = timedelta(hours=23)
EVENT_SEARCH_LIMIT_SECONDS = 10.0
EVENT_RETENTION_LIMIT = timedelta(days=30)
TOKYO = ZoneInfo("Asia/Tokyo")
logger = logging.getLogger("app.services.payments")


@dataclass(frozen=True)
class PurchaseResult:
    response: PurchaseResponse
    created: bool


def utc_now() -> datetime:
    return datetime.now(UTC)


def _aware_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def calculate_valid_until(paid_at: datetime) -> datetime:
    """Return one Japanese calendar year after the success-event timestamp."""
    local = _aware_utc(paid_at).astimezone(TOKYO)
    try:
        result = local.replace(year=local.year + 1)
    except ValueError:
        # The only invalid same-month/day replacement is February 29.
        result = local.replace(year=local.year + 1, day=28)
    return result.astimezone(UTC)


def _plan_state_row(session: Session, user_id: uuid.UUID) -> UserPlanState:
    state = session.get(UserPlanState, user_id)
    if state is None:
        raise RuntimeError("user plan state was not initialized")
    return state


def _active_family_purchase(
    session: Session, state: UserPlanState, now: datetime
) -> PaymentPurchase | None:
    if state.latest_purchase_id is None:
        return None
    purchase = session.get(PaymentPurchase, state.latest_purchase_id)
    if (
        purchase is not None
        and purchase.status == "fulfilled"
        and purchase.paid_at is not None
        and purchase.valid_until is not None
        and purchase.paid_at <= now < purchase.valid_until
    ):
        return purchase
    return None


def _latest_visible_purchase(
    session: Session, user_id: uuid.UUID
) -> PaymentPurchase | None:
    in_progress = session.scalar(
        select(PaymentPurchase)
        .where(
            PaymentPurchase.user_id == user_id,
            PaymentPurchase.status.in_(IN_PROGRESS_STATUSES),
        )
        .order_by(PaymentPurchase.created_at.desc(), PaymentPurchase.id.desc())
    )
    if in_progress is not None:
        return in_progress
    return session.scalar(
        select(PaymentPurchase)
        .where(PaymentPurchase.user_id == user_id)
        .order_by(PaymentPurchase.created_at.desc(), PaymentPurchase.id.desc())
    )


def build_plan_state(
    session: Session,
    user_id: uuid.UUID,
    *,
    now: datetime | None = None,
    purchase_action_override: PurchaseAction | None = None,
) -> PlanStateResponse:
    current = _aware_utc(now or utc_now())
    state = _plan_state_row(session, user_id)
    active = _active_family_purchase(session, state, current)
    latest_fulfilled = (
        session.get(PaymentPurchase, state.latest_purchase_id)
        if state.latest_purchase_id is not None
        else None
    )
    visible = _latest_visible_purchase(session, user_id)
    person_count = session.scalar(
        select(func.count()).select_from(Person).where(Person.user_id == user_id)
    )
    person_count = int(person_count or 0)

    free_person_id = None
    if state.free_selection_epoch == state.selection_epoch:
        free_person_id = state.free_person_id

    plan = PlanName.FAMILY if active is not None else PlanName.FREE
    if purchase_action_override is not None:
        action = purchase_action_override
    elif person_count == 0 or active is not None:
        action = PurchaseAction.NONE
    elif visible is None:
        action = PurchaseAction.CREATE
    elif visible.status == "open":
        action = PurchaseAction.RESUME
    elif visible.status in {"creating", "pending", "review_required"}:
        action = PurchaseAction.RECHECK
    else:
        action = PurchaseAction.CREATE

    return PlanStateResponse(
        plan=plan,
        valid_from=latest_fulfilled.paid_at if latest_fulfilled else None,
        valid_until=latest_fulfilled.valid_until if latest_fulfilled else None,
        free_person_id=free_person_id,
        selection_epoch=state.selection_epoch,
        free_person_selection_required=(
            active is None and person_count > 0 and free_person_id is None
        ),
        person_count=person_count,
        can_add_person=(person_count == 0 or (active is not None and person_count < 3)),
        purchase_id=visible.id if visible else None,
        purchase_status=(
            PurchaseStatus(visible.status) if visible else PurchaseStatus.NONE
        ),
        purchase_action=action,
    )


def get_recording_access(
    session: Session,
    user_id: uuid.UUID,
    person_id: uuid.UUID,
    *,
    now: datetime | None = None,
) -> RecordingAccess:
    plan = build_plan_state(session, user_id, now=now)
    if plan.plan == PlanName.FAMILY or plan.free_person_id == person_id:
        return RecordingAccess.ALLOWED
    if plan.free_person_id is None:
        return RecordingAccess.SELECT_FREE_PERSON
    return RecordingAccess.FAMILY_PLAN_REQUIRED


def require_recording_access(
    session: Session,
    user_id: uuid.UUID,
    person_id: uuid.UUID,
    *,
    now: datetime | None = None,
) -> None:
    """Raise the API 17.2.3 business error when recording is unavailable.

    Callers must complete their existing authentication and ownership checks first.
    Keeping the mapping here prevents each conversation service from drifting on
    status codes or error codes while leaving read-only record/profile operations
    outside the plan restriction.
    """
    access = get_recording_access(session, user_id, person_id, now=now)
    if access == RecordingAccess.SELECT_FREE_PERSON:
        raise AppError(
            409,
            ErrorCode.FREE_PERSON_SELECTION_REQUIRED,
            "無料で記録を続ける方を選んでください。",
        )
    if access == RecordingAccess.FAMILY_PLAN_REQUIRED:
        raise AppError(
            403,
            ErrorCode.FAMILY_PLAN_REQUIRED,
            "この方の記録を続けるには、つなぐプラスが必要です。",
        )


def select_free_person(
    session: Session,
    user_id: uuid.UUID,
    person_id: uuid.UUID,
    selection_epoch: int,
    *,
    only_if_sole_person: bool = False,
    now: datetime | None = None,
) -> PlanStateResponse:
    current = _aware_utc(now or utc_now())
    session.execute(
        select(User).where(User.id == user_id).with_for_update()
    ).scalar_one()
    state = session.execute(
        select(UserPlanState).where(UserPlanState.user_id == user_id).with_for_update()
    ).scalar_one()
    person = session.get(Person, person_id)
    if person is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    if person.user_id != user_id:
        raise AppError(403, ErrorCode.ACCESS_DENIED)
    if _active_family_purchase(session, state, current) is not None:
        raise AppError(
            409, ErrorCode.PLAN_STATE_CHANGED, "利用状況が変更されています。"
        )
    if state.selection_epoch != selection_epoch:
        raise AppError(
            409, ErrorCode.PLAN_STATE_CHANGED, "利用状況が変更されています。"
        )
    if state.free_selection_epoch == selection_epoch:
        if state.free_person_id != person_id:
            raise AppError(
                409,
                ErrorCode.FREE_PERSON_ALREADY_SELECTED,
                "無料で利用する方はすでに決定されています。",
            )
        return build_plan_state(session, user_id, now=current)
    if only_if_sole_person:
        person_count = session.scalar(
            select(func.count()).select_from(Person).where(Person.user_id == user_id)
        )
        if person_count != 1:
            raise AppError(
                409, ErrorCode.PLAN_STATE_CHANGED, "利用状況が変更されています。"
            )
    state.free_person_id = person_id
    state.free_selection_epoch = selection_epoch
    session.flush()
    return build_plan_state(session, user_id, now=current)


def _payment_unavailable() -> AppError:
    return AppError(
        503,
        ErrorCode.PAYMENT_STATUS_UNAVAILABLE,
        "支払い状況を確認できません。時間をおいて再度お試しください。",
    )


def _purchase_pending() -> AppError:
    return AppError(
        409,
        ErrorCode.PURCHASE_PENDING,
        "購入状況を確認しています。しばらくしてから再度お試しください。",
    )


def _raise_after_reconciliation(plan: PlanStateResponse) -> None:
    if plan.plan == PlanName.FAMILY:
        raise AppError(409, ErrorCode.FAMILY_PLAN_ACTIVE, "つなぐプラスを利用中です。")
    raise _purchase_pending()


def _checkout_params(
    purchase_id: uuid.UUID,
    price_id: str,
    success_url: str,
    cancel_url: str,
) -> dict[str, object]:
    metadata = {"purchase_id": str(purchase_id)}
    return {
        "mode": "payment",
        "line_items": [{"price": price_id, "quantity": 1}],
        "payment_method_types": ["card"],
        "automatic_tax": {"enabled": False},
        "allow_promotion_codes": False,
        "locale": "ja",
        "success_url": success_url,
        "cancel_url": cancel_url,
        "metadata": metadata,
        "payment_intent_data": {"metadata": metadata},
    }


def _metadata(value: object) -> dict[str, object]:
    return value if isinstance(value, dict) else {}


def _string(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _integer(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _remaining_timeout(deadline: float) -> float:
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise StripeUnavailableError()
    return remaining


def _payment_intent_id(checkout: dict[str, object]) -> str | None:
    value = checkout.get("payment_intent")
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return _string(value.get("id"))
    return None


def _checkout_matches(
    checkout: dict[str, object],
    purchase: PaymentPurchase,
    *,
    require_line_items: bool,
) -> bool:
    metadata = _metadata(checkout.get("metadata"))
    if (
        checkout.get("livemode") is not False
        or checkout.get("mode") != "payment"
        or checkout.get("amount_total") != AMOUNT
        or checkout.get("currency") != CURRENCY
        or metadata.get("purchase_id") != str(purchase.id)
    ):
        return False
    session_id = _string(checkout.get("id"))
    if (
        purchase.stripe_checkout_session_id is not None
        and session_id != purchase.stripe_checkout_session_id
    ):
        return False
    payment_intent_id = _payment_intent_id(checkout)
    if (
        purchase.stripe_payment_intent_id is not None
        and payment_intent_id != purchase.stripe_payment_intent_id
    ):
        return False
    if not require_line_items:
        return True
    line_items = checkout.get("line_items")
    if not isinstance(line_items, dict):
        return False
    data = line_items.get("data")
    if not isinstance(data, list) or len(data) != 1 or not isinstance(data[0], dict):
        return False
    item = data[0]
    price = item.get("price")
    price_id = price.get("id") if isinstance(price, dict) else price
    return price_id == purchase.stripe_price_id and item.get("quantity") == 1


def _lock_plan_and_purchase(
    session: Session, purchase_id: uuid.UUID
) -> tuple[UserPlanState, PaymentPurchase]:
    known = session.get(PaymentPurchase, purchase_id)
    if known is None:
        raise RuntimeError("payment purchase was not found")
    session.execute(
        select(User).where(User.id == known.user_id).with_for_update()
    ).scalar_one()
    state = session.execute(
        select(UserPlanState)
        .where(UserPlanState.user_id == known.user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one()
    purchase = session.execute(
        select(PaymentPurchase)
        .where(PaymentPurchase.id == purchase_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one()
    return state, purchase


def _set_review_required(session: Session, purchase_id: uuid.UUID, reason: str) -> None:
    _, purchase = _lock_plan_and_purchase(session, purchase_id)
    _mark_review_required(purchase, reason)
    session.commit()


def _mark_review_required(purchase: PaymentPurchase, reason: str) -> bool:
    """Quarantine active purchases without reviving or overwriting terminal states."""
    if purchase.status in {"fulfilled", "expired", "failed"}:
        if purchase.review_reason is None and purchase.status != "fulfilled":
            purchase.review_reason = reason
        return False
    if purchase.status == "review_required":
        return False
    purchase.status = "review_required"
    if purchase.review_reason is None:
        purchase.review_reason = reason
    return True


def _apply_checkout_result(
    purchase: PaymentPurchase,
    checkout: dict[str, object],
    *,
    allow_review_recovery: bool = False,
) -> None:
    """Apply a verified Checkout snapshot without committing the transaction."""
    if purchase.status in {"fulfilled", "expired", "failed"} or (
        purchase.status == "review_required" and not allow_review_recovery
    ):
        return
    session_id = _string(checkout.get("id"))
    if session_id is None:
        purchase.status = "review_required"
        purchase.review_reason = "checkout_response_missing_id"
        return
    purchase.stripe_checkout_session_id = session_id
    payment_intent_id = _payment_intent_id(checkout)
    if payment_intent_id is not None:
        purchase.stripe_payment_intent_id = payment_intent_id
    expires_at = _integer(checkout.get("expires_at"))
    if expires_at is not None:
        purchase.checkout_expires_at = datetime.fromtimestamp(expires_at, UTC)
    if purchase.status == "pending":
        # A stale open/expired snapshot must not undo a result-waiting state set by
        # a newer Checkout or PaymentIntent notification.
        return
    status = checkout.get("status")
    payment_status = checkout.get("payment_status")
    purchase.review_reason = None
    if status == "open" and payment_status == "unpaid":
        purchase.status = "open"
    elif status == "expired" and payment_status == "unpaid":
        purchase.status = "expired"
    else:
        purchase.status = "pending"


def _save_checkout_result(
    session: Session,
    purchase_id: uuid.UUID,
    checkout: dict[str, object],
    *,
    allow_review_recovery: bool = False,
) -> PaymentPurchase:
    _, purchase = _lock_plan_and_purchase(session, purchase_id)
    recovering_review = purchase.status == "review_required" and allow_review_recovery
    recovery_reason = purchase.review_reason
    if purchase.status == "fulfilled" or (
        purchase.status == "review_required" and not allow_review_recovery
    ):
        return purchase
    if not _checkout_matches(checkout, purchase, require_line_items=False):
        _mark_review_required(purchase, "checkout_response_mismatch")
        session.commit()
        return purchase
    _apply_checkout_result(
        purchase, checkout, allow_review_recovery=allow_review_recovery
    )
    if recovering_review and purchase.status == "pending":
        # Keep the purchase quarantined until immutable success evidence is found.
        # Verified Stripe identifiers may be saved, but eligibility is not restored yet.
        purchase.status = "review_required"
        purchase.review_reason = recovery_reason
    session.commit()
    return purchase


def _send_checkout_create(
    session: Session,
    user_id: uuid.UUID,
    purchase: PaymentPurchase,
    gateway: StripeGateway,
    *,
    created: bool,
    now: datetime,
) -> PurchaseResult:
    try:
        checkout = gateway.create_checkout(
            purchase.checkout_request_params,
            purchase.stripe_idempotency_key,
            purchase.stripe_api_version,
        )
    except StripeRequestInProgressError:
        raise _purchase_pending() from None
    except StripeServerError:
        if not created:
            _, locked = _lock_plan_and_purchase(session, purchase.id)
            if locked.status == "creating":
                locked.status = "review_required"
                locked.review_reason = "creation_retry_server_error"
            session.commit()
        raise _payment_unavailable() from None
    except StripeUnavailableError:
        raise _payment_unavailable() from None
    except (StripeConfigError, StripeRequestError):
        _, locked = _lock_plan_and_purchase(session, purchase.id)
        if locked.status == "creating":
            locked.status = "failed"
        session.commit()
        raise _payment_unavailable() from None

    session.refresh(purchase)
    if not _checkout_matches(checkout, purchase, require_line_items=False):
        _set_review_required(session, purchase.id, "checkout_response_mismatch")
        raise _payment_unavailable()
    saved = _save_checkout_result(session, purchase.id, checkout)
    if saved.status == "fulfilled":
        raise AppError(409, ErrorCode.FAMILY_PLAN_ACTIVE, "つなぐプラスを利用中です。")
    if saved.status != "open":
        plan = reconcile_purchase(session, user_id, saved.id, gateway, now=now)
        _raise_after_reconciliation(plan)
    checkout_url = _string(checkout.get("url"))
    if not checkout_url or not checkout_url.startswith("https://"):
        _set_review_required(session, saved.id, "checkout_url_missing")
        raise _payment_unavailable()
    return PurchaseResult(
        PurchaseResponse(purchase_id=saved.id, checkout_url=checkout_url), created
    )


def _check_purchase_preconditions(
    session: Session, user_id: uuid.UUID, now: datetime
) -> tuple[UserPlanState, int]:
    session.execute(
        select(User).where(User.id == user_id).with_for_update()
    ).scalar_one()
    state = session.execute(
        select(UserPlanState).where(UserPlanState.user_id == user_id).with_for_update()
    ).scalar_one()
    count = session.scalar(
        select(func.count()).select_from(Person).where(Person.user_id == user_id)
    )
    person_count = int(count or 0)
    if person_count == 0:
        raise AppError(
            409,
            ErrorCode.PERSON_REGISTRATION_REQUIRED,
            "先に本人を登録してください。",
        )
    if _active_family_purchase(session, state, now) is not None:
        raise AppError(409, ErrorCode.FAMILY_PLAN_ACTIVE, "つなぐプラスを利用中です。")
    return state, person_count


def start_purchase(
    session: Session,
    user_id: uuid.UUID,
    gateway: StripeGateway,
    retry_purchase_id: uuid.UUID | None = None,
    *,
    now: datetime | None = None,
) -> PurchaseResult:
    current = _aware_utc(now or utc_now())

    if retry_purchase_id is not None:
        purchase = session.get(PaymentPurchase, retry_purchase_id)
        if purchase is None:
            raise AppError(404, ErrorCode.NOT_FOUND)
        if purchase.user_id != user_id:
            raise AppError(403, ErrorCode.ACCESS_DENIED)
        _check_purchase_preconditions(session, user_id, current)
        purchase = session.execute(
            select(PaymentPurchase)
            .where(PaymentPurchase.id == retry_purchase_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one()
        if purchase.status == "open":
            session.commit()
            return _resume_checkout(
                session,
                user_id,
                purchase,
                gateway,
                current,
                created=False,
                allow_new_purchase=False,
            )
        if purchase.status in {"pending", "review_required"}:
            session.rollback()
            raise _purchase_pending()
        if purchase.status != "creating":
            session.rollback()
            raise AppError(
                409, ErrorCode.PLAN_STATE_CHANGED, "利用状況が変更されています。"
            )
        if purchase.stripe_checkout_session_id is not None:
            session.commit()
            return _resume_checkout(
                session,
                user_id,
                purchase,
                gateway,
                current,
                created=False,
                allow_new_purchase=False,
            )
        if not _can_retry_creation(purchase, current):
            purchase.status = "review_required"
            purchase.review_reason = "creation_retry_window_or_data_invalid"
            session.commit()
            raise _purchase_pending()
        session.commit()
        return _send_checkout_create(
            session, user_id, purchase, gateway, created=False, now=current
        )

    _check_purchase_preconditions(session, user_id, current)
    in_progress = session.scalar(
        select(PaymentPurchase)
        .where(
            PaymentPurchase.user_id == user_id,
            PaymentPurchase.status.in_(IN_PROGRESS_STATUSES),
        )
        .with_for_update()
    )
    if in_progress is not None:
        if in_progress.status == "open":
            session.commit()
            return _resume_checkout(
                session,
                user_id,
                in_progress,
                gateway,
                current,
                created=False,
                allow_new_purchase=True,
            )
        session.rollback()
        raise _purchase_pending()

    try:
        config = gateway.checkout_config()
    except StripeConfigError as exc:
        session.rollback()
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc

    purchase_id = uuid.uuid4()
    params = _checkout_params(
        purchase_id,
        config.price_id,
        config.success_url,
        config.cancel_url,
    )
    purchase = PaymentPurchase(
        id=purchase_id,
        user_id=user_id,
        status="creating",
        amount=AMOUNT,
        currency=CURRENCY,
        stripe_price_id=config.price_id,
        stripe_idempotency_key=f"purchase-{purchase_id}",
        checkout_request_params=params,
        stripe_api_version=config.api_version,
        first_create_attempt_at=current,
    )
    session.add(purchase)
    session.commit()
    return _send_checkout_create(
        session, user_id, purchase, gateway, created=True, now=current
    )


def _resume_checkout(
    session: Session,
    user_id: uuid.UUID,
    purchase: PaymentPurchase,
    gateway: StripeGateway,
    now: datetime,
    *,
    created: bool,
    allow_new_purchase: bool,
) -> PurchaseResult:
    session_id = purchase.stripe_checkout_session_id
    if session_id is None:
        raise _purchase_pending()
    try:
        checkout = gateway.retrieve_checkout(session_id, purchase.stripe_api_version)
    except StripeUnavailableError:
        raise _payment_unavailable() from None
    except StripeConfigError:
        raise _payment_unavailable() from None
    except StripeRequestError:
        _set_review_required(session, purchase.id, "checkout_retrieval_failed")
        raise _payment_unavailable() from None
    session.refresh(purchase)
    if not _checkout_matches(checkout, purchase, require_line_items=True):
        _set_review_required(session, purchase.id, "checkout_retrieval_mismatch")
        raise _payment_unavailable()
    saved = _save_checkout_result(session, purchase.id, checkout)
    if saved.status == "expired":
        if not allow_new_purchase:
            raise AppError(
                409, ErrorCode.PLAN_STATE_CHANGED, "利用状況が変更されています。"
            )
        return start_purchase(session, user_id, gateway, now=now)
    if saved.status != "open":
        plan = reconcile_purchase(session, user_id, saved.id, gateway, now=now)
        _raise_after_reconciliation(plan)
    url = _string(checkout.get("url"))
    if not url or not url.startswith("https://"):
        _set_review_required(session, saved.id, "checkout_url_missing")
        raise _payment_unavailable()
    return PurchaseResult(
        PurchaseResponse(purchase_id=saved.id, checkout_url=url), created
    )


def _can_retry_creation(purchase: PaymentPurchase, now: datetime) -> bool:
    attempted = purchase.first_create_attempt_at
    params = purchase.checkout_request_params
    if attempted is None or not isinstance(params, dict) or not params:
        return False
    elapsed = now - _aware_utc(attempted)
    return timedelta(0) <= elapsed < RETRY_CREATION_LIMIT


def _find_checkout_for_purchase(
    gateway: StripeGateway,
    purchase: PaymentPurchase,
    now: datetime,
    deadline: float,
) -> dict[str, object] | None:
    if purchase.stripe_payment_intent_id:
        page = gateway.list_checkout_sessions(
            {
                "payment_intent": purchase.stripe_payment_intent_id,
                "limit": 100,
                "expand": ["data.line_items.data.price"],
            },
            purchase.stripe_api_version,
            timeout_seconds=_remaining_timeout(deadline),
        )
        for checkout in page.data:
            if _metadata(checkout.get("metadata")).get("purchase_id") == str(
                purchase.id
            ):
                return checkout
        return None
    if purchase.first_create_attempt_at is None:
        return None
    params: dict[str, object] = {
        "created": {
            "gte": int(
                (
                    _aware_utc(purchase.first_create_attempt_at) - timedelta(minutes=5)
                ).timestamp()
            ),
            "lte": int(now.timestamp()),
        },
        "limit": 100,
        "expand": ["data.line_items.data.price"],
    }
    for _ in range(3):
        page = gateway.list_checkout_sessions(
            params,
            purchase.stripe_api_version,
            timeout_seconds=_remaining_timeout(deadline),
        )
        for checkout in page.data:
            if _metadata(checkout.get("metadata")).get("purchase_id") == str(
                purchase.id
            ):
                return checkout
        if not page.has_more or not page.data:
            break
        last_id = _string(page.data[-1].get("id"))
        if last_id is None:
            raise StripeRequestError()
        params["starting_after"] = last_id
    return None


def _event_object(event: dict[str, object]) -> dict[str, object] | None:
    data = event.get("data")
    if not isinstance(data, dict):
        return None
    value = data.get("object")
    return value if isinstance(value, dict) else None


def _find_payment_success_event(
    session: Session,
    purchase: PaymentPurchase,
    gateway: StripeGateway,
    now: datetime,
    deadline: float,
) -> tuple[str, datetime] | None:
    stored = session.scalar(
        select(StripeWebhookEvent)
        .where(
            StripeWebhookEvent.purchase_id == purchase.id,
            StripeWebhookEvent.event_type == "payment_intent.succeeded",
        )
        .order_by(StripeWebhookEvent.event_created_at.asc())
    )
    if (
        stored is not None
        and purchase.stripe_payment_intent_id is not None
        and stored.stripe_object_id == purchase.stripe_payment_intent_id
    ):
        return stored.event_id, stored.event_created_at
    if purchase.stripe_payment_intent_id is None:
        return None
    start = purchase.created_at or now
    params: dict[str, object] = {
        "type": "payment_intent.succeeded",
        "created": {
            "gte": int((_aware_utc(start) - timedelta(minutes=5)).timestamp()),
            "lte": int(now.timestamp()),
        },
        "limit": 100,
    }
    for _ in range(3):
        page: StripePage = gateway.list_events(
            params,
            purchase.stripe_api_version,
            timeout_seconds=_remaining_timeout(deadline),
        )
        for event in page.data:
            obj = _event_object(event)
            if obj is None or obj.get("id") != purchase.stripe_payment_intent_id:
                continue
            if _metadata(obj.get("metadata")).get("purchase_id") != str(purchase.id):
                continue
            event_id = _string(event.get("id"))
            created = _integer(event.get("created"))
            if event_id is not None and created is not None:
                return event_id, datetime.fromtimestamp(created, UTC)
        if not page.has_more or not page.data:
            break
        last_id = _string(page.data[-1].get("id"))
        if last_id is None:
            raise StripeRequestError()
        params["starting_after"] = last_id
    return None


def _upsert_event(
    session: Session,
    event_id: str,
    event_type: str,
    object_id: str,
    purchase_id: uuid.UUID,
    event_created_at: datetime,
) -> StripeWebhookEvent:
    session.execute(
        insert(StripeWebhookEvent)
        .values(
            event_id=event_id,
            event_type=event_type,
            stripe_object_id=object_id,
            purchase_id=purchase_id,
            event_created_at=event_created_at,
        )
        .on_conflict_do_nothing(index_elements=[StripeWebhookEvent.event_id])
    )
    return session.execute(
        select(StripeWebhookEvent)
        .where(StripeWebhookEvent.event_id == event_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one()


def _fulfill_purchase(
    session: Session,
    purchase_id: uuid.UUID,
    event_id: str,
    paid_at: datetime,
    *,
    now: datetime,
) -> bool:
    purchase = session.get(PaymentPurchase, purchase_id)
    if purchase is None:
        return False
    session.execute(
        select(User).where(User.id == purchase.user_id).with_for_update()
    ).scalar_one()
    state = session.execute(
        select(UserPlanState)
        .where(UserPlanState.user_id == purchase.user_id)
        .with_for_update()
    ).scalar_one()
    purchase = session.execute(
        select(PaymentPurchase)
        .where(PaymentPurchase.id == purchase_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one()
    event = session.execute(
        select(StripeWebhookEvent)
        .where(StripeWebhookEvent.event_id == event_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if purchase.status == "fulfilled":
        if event is not None and event.processed_at is None:
            event.processed_at = now
        session.commit()
        return True
    if purchase.status not in {"creating", "open", "pending"}:
        _mark_review_required(purchase, "success_event_for_ineligible_status")
        if event is not None:
            event.processed_at = now
        session.commit()
        logger.warning(
            "payment entitlement not applied purchase_id=%s event_id=%s "
            "result=ineligible_status",
            purchase.id,
            event_id,
        )
        return False
    paid = _aware_utc(paid_at)
    latest = (
        session.get(PaymentPurchase, state.latest_purchase_id)
        if state.latest_purchase_id is not None
        else None
    )
    if (
        latest is not None
        and latest.id != purchase.id
        and latest.status == "fulfilled"
        and (
            _aware_utc(latest.created_at) > _aware_utc(purchase.created_at)
            or (latest.paid_at is not None and _aware_utc(latest.paid_at) > paid)
        )
    ):
        purchase.status = "review_required"
        purchase.review_reason = "newer_fulfilled_purchase"
        if event is not None:
            event.processed_at = now
        session.commit()
        logger.warning(
            "payment entitlement not applied purchase_id=%s event_id=%s "
            "result=newer_fulfilled_purchase",
            purchase.id,
            event_id,
        )
        return False
    other_active = session.scalar(
        select(PaymentPurchase).where(
            PaymentPurchase.user_id == purchase.user_id,
            PaymentPurchase.id != purchase.id,
            PaymentPurchase.status == "fulfilled",
            PaymentPurchase.paid_at <= now,
            PaymentPurchase.valid_until > now,
        )
    )
    if other_active is not None:
        purchase.status = "review_required"
        purchase.review_reason = "overlapping_fulfilled_purchase"
        if event is not None:
            event.processed_at = now
        session.commit()
        logger.warning(
            "payment entitlement not applied purchase_id=%s event_id=%s "
            "result=overlapping_fulfilled_purchase",
            purchase.id,
            event_id,
        )
        return False
    purchase.status = "fulfilled"
    purchase.payment_success_event_id = event_id
    purchase.paid_at = paid
    purchase.valid_until = calculate_valid_until(paid)
    purchase.fulfilled_at = now
    purchase.review_reason = None
    state.latest_purchase_id = purchase.id
    state.selection_epoch += 1
    if event is not None:
        event.processed_at = now
    session.commit()
    logger.info(
        "payment entitlement applied purchase_id=%s event_id=%s result=fulfilled",
        purchase.id,
        event_id,
    )
    return True


def reconcile_purchase(
    session: Session,
    user_id: uuid.UUID,
    purchase_id: uuid.UUID,
    gateway: StripeGateway,
    *,
    now: datetime | None = None,
) -> PlanStateResponse:
    return _reconcile_purchase(
        session,
        user_id,
        purchase_id,
        gateway,
        now=now,
        allow_review_recovery=False,
    )


def reconcile_purchase_for_developer(
    session: Session,
    purchase_id: uuid.UUID,
    gateway: StripeGateway,
    *,
    now: datetime | None = None,
) -> PlanStateResponse:
    """Explicitly re-verify a quarantined purchase using the normal safeguards."""
    purchase = session.get(PaymentPurchase, purchase_id)
    if purchase is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    if purchase.status != "review_required":
        raise AppError(
            409, ErrorCode.PLAN_STATE_CHANGED, "対象は再照合待ちではありません。"
        )
    return _reconcile_purchase(
        session,
        purchase.user_id,
        purchase_id,
        gateway,
        now=now,
        allow_review_recovery=True,
    )


def _reconcile_purchase(
    session: Session,
    user_id: uuid.UUID,
    purchase_id: uuid.UUID,
    gateway: StripeGateway,
    *,
    now: datetime | None,
    allow_review_recovery: bool,
) -> PlanStateResponse:
    current = _aware_utc(now or utc_now())
    purchase = session.get(PaymentPurchase, purchase_id)
    if purchase is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    if purchase.user_id != user_id:
        raise AppError(403, ErrorCode.ACCESS_DENIED)
    recovery_reason = purchase.review_reason if allow_review_recovery else None
    if purchase.status in {"fulfilled", "expired", "failed"} or (
        purchase.status == "review_required" and not allow_review_recovery
    ):
        return build_plan_state(session, user_id, now=current)

    deadline = monotonic() + EVENT_SEARCH_LIMIT_SECONDS
    try:
        if purchase.stripe_checkout_session_id is not None:
            checkout = gateway.retrieve_checkout(
                purchase.stripe_checkout_session_id,
                purchase.stripe_api_version,
                timeout_seconds=_remaining_timeout(deadline),
            )
        else:
            checkout = _find_checkout_for_purchase(gateway, purchase, current, deadline)
    except StripeUnavailableError:
        raise _payment_unavailable() from None
    except StripeConfigError:
        raise _payment_unavailable() from None
    except StripeRequestError:
        _set_review_required(session, purchase.id, "reconciliation_lookup_failed")
        return build_plan_state(session, user_id, now=current)

    if checkout is None:
        if purchase.status == "creating" and _can_retry_creation(purchase, current):
            return build_plan_state(
                session,
                user_id,
                now=current,
                purchase_action_override=PurchaseAction.RETRY_CREATION,
            )
        if purchase.status == "creating":
            _set_review_required(
                session, purchase.id, "creation_retry_window_or_data_invalid"
            )
        return build_plan_state(session, user_id, now=current)

    session.refresh(purchase)
    if not _checkout_matches(checkout, purchase, require_line_items=True):
        _set_review_required(session, purchase.id, "checkout_reconciliation_mismatch")
        return build_plan_state(session, user_id, now=current)
    purchase = _save_checkout_result(
        session,
        purchase.id,
        checkout,
        allow_review_recovery=allow_review_recovery,
    )
    if purchase.status in {"open", "expired"}:
        return build_plan_state(session, user_id, now=current)
    try:
        success = _find_payment_success_event(
            session, purchase, gateway, current, deadline
        )
    except StripeUnavailableError:
        if allow_review_recovery:
            _set_review_required(
                session,
                purchase.id,
                recovery_reason or "developer_reconciliation_incomplete",
            )
        raise _payment_unavailable() from None
    except StripeConfigError:
        if allow_review_recovery:
            _set_review_required(
                session,
                purchase.id,
                recovery_reason or "developer_reconciliation_incomplete",
            )
        raise _payment_unavailable() from None
    except StripeRequestError:
        _set_review_required(session, purchase.id, "success_event_lookup_failed")
        return build_plan_state(session, user_id, now=current)
    if success is None:
        if allow_review_recovery:
            _set_review_required(
                session,
                purchase.id,
                recovery_reason or "developer_reconciliation_incomplete",
            )
            return build_plan_state(session, user_id, now=current)
        retention_anchor = purchase.first_create_attempt_at or purchase.created_at
        if (
            retention_anchor is not None
            and current - _aware_utc(retention_anchor) >= EVENT_RETENTION_LIMIT
        ):
            _set_review_required(
                session, purchase.id, "success_event_retention_window_expired"
            )
        return build_plan_state(session, user_id, now=current)
    event_id, paid_at = success
    _, purchase = _lock_plan_and_purchase(session, purchase.id)
    if allow_review_recovery:
        if not _checkout_matches(checkout, purchase, require_line_items=True):
            _mark_review_required(purchase, "checkout_reconciliation_mismatch")
            session.commit()
            return build_plan_state(session, user_id, now=current)
        _apply_checkout_result(purchase, checkout, allow_review_recovery=True)
    payment_intent_id = purchase.stripe_payment_intent_id
    if payment_intent_id is None:
        _set_review_required(session, purchase.id, "payment_intent_missing")
        return build_plan_state(session, user_id, now=current)
    event = _upsert_event(
        session,
        event_id,
        "payment_intent.succeeded",
        payment_intent_id,
        purchase.id,
        paid_at,
    )
    logger.info(
        "stripe event received purchase_id=%s event_id=%s "
        "event_type=payment_intent.succeeded result=reconciled",
        purchase.id,
        event_id,
    )
    if not allow_review_recovery:
        session.commit()
    _fulfill_purchase(session, purchase.id, event.event_id, paid_at, now=current)
    return build_plan_state(session, user_id, now=current)


def _purchase_from_webhook_object(
    session: Session, event_type: str, obj: dict[str, object]
) -> PaymentPurchase | None:
    metadata = _metadata(obj.get("metadata"))
    raw_purchase_id = metadata.get("purchase_id")
    if isinstance(raw_purchase_id, str):
        try:
            purchase_id = uuid.UUID(raw_purchase_id)
        except ValueError:
            return None
        return session.get(PaymentPurchase, purchase_id)
    object_id = _string(obj.get("id"))
    if object_id is None:
        return None
    if event_type.startswith("checkout.session."):
        return session.scalar(
            select(PaymentPurchase).where(
                PaymentPurchase.stripe_checkout_session_id == object_id
            )
        )
    return session.scalar(
        select(PaymentPurchase).where(
            PaymentPurchase.stripe_payment_intent_id == object_id
        )
    )


def process_webhook(
    session: Session,
    gateway: StripeGateway,
    payload: bytes,
    signature: str | None,
    *,
    now: datetime | None = None,
) -> None:
    current = _aware_utc(now or utc_now())
    try:
        event = gateway.construct_event(payload, signature)
    except StripeSignatureError:
        raise AppError(400, ErrorCode.BAD_REQUEST, "通知を検証できません。") from None
    except StripeConfigError as exc:
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from exc
    event_type = _string(event.get("type"))
    if event_type not in SUPPORTED_EVENTS:
        return
    event_id = _string(event.get("id"))
    event_created = _integer(event.get("created"))
    obj = _event_object(event)
    object_id = _string(obj.get("id")) if obj else None
    if event_id is None or event_created is None or obj is None or object_id is None:
        raise AppError(400, ErrorCode.BAD_REQUEST, "通知を検証できません。")
    event_time = datetime.fromtimestamp(event_created, UTC)
    duplicate = session.get(StripeWebhookEvent, event_id)
    if duplicate is not None and duplicate.processed_at is not None:
        return
    purchase = _purchase_from_webhook_object(session, event_type, obj)
    if purchase is None:
        logger.info(
            "stripe event ignored event_id=%s event_type=%s result=purchase_not_found",
            event_id,
            event_type,
        )
        return

    try:
        if event_type.startswith("checkout.session."):
            checkout = gateway.retrieve_checkout(object_id, purchase.stripe_api_version)
        elif purchase.stripe_checkout_session_id is not None:
            checkout = gateway.retrieve_checkout(
                purchase.stripe_checkout_session_id, purchase.stripe_api_version
            )
        else:
            params: dict[str, object] = {
                "payment_intent": object_id,
                "limit": 100,
                "expand": ["data.line_items.data.price"],
            }
            page = gateway.list_checkout_sessions(params, purchase.stripe_api_version)
            checkout = next(
                (
                    item
                    for item in page.data
                    if _metadata(item.get("metadata")).get("purchase_id")
                    == str(purchase.id)
                ),
                None,
            )
    except StripeUnavailableError:
        _, purchase = _lock_plan_and_purchase(session, purchase.id)
        event_row = _upsert_event(
            session,
            event_id,
            event_type,
            object_id,
            purchase.id,
            event_time,
        )
        session.commit()
        logger.info(
            "stripe event received purchase_id=%s event_id=%s event_type=%s "
            "result=lookup_unavailable",
            purchase.id,
            event_id,
            event_type,
        )
        if event_row.processed_at is not None:
            return
        raise _payment_unavailable() from None
    except StripeConfigError:
        raise _payment_unavailable() from None
    except StripeRequestError:
        checkout = None
    if checkout is None:
        _, purchase = _lock_plan_and_purchase(session, purchase.id)
        event_row = _upsert_event(
            session,
            event_id,
            event_type,
            object_id,
            purchase.id,
            event_time,
        )
        session.commit()
        logger.info(
            "stripe event received purchase_id=%s event_id=%s event_type=%s "
            "result=lookup_incomplete",
            purchase.id,
            event_id,
            event_type,
        )
        if event_row.processed_at is not None:
            return
        raise _payment_unavailable()

    _, purchase = _lock_plan_and_purchase(session, purchase.id)
    event_row = _upsert_event(
        session, event_id, event_type, object_id, purchase.id, event_time
    )
    if event_row.processed_at is not None:
        session.commit()
        return
    logger.info(
        "stripe event received purchase_id=%s event_id=%s event_type=%s "
        "result=verified",
        purchase.id,
        event_id,
        event_type,
    )
    if not _checkout_matches(checkout, purchase, require_line_items=True):
        _mark_review_required(purchase, "webhook_purchase_mismatch")
        event_row.processed_at = current
        session.commit()
        logger.warning(
            "stripe event not applied purchase_id=%s event_id=%s "
            "result=webhook_purchase_mismatch",
            purchase.id,
            event_id,
        )
        return

    _apply_checkout_result(purchase, checkout)
    if event_type == "checkout.session.expired":
        event_row.processed_at = current
        session.commit()
        return
    if event_type == "checkout.session.completed":
        event_row.processed_at = current
        session.commit()
        return
    # Only payment_intent.succeeded supplies the immutable paid_at source.
    if purchase.stripe_payment_intent_id != object_id:
        _mark_review_required(purchase, "payment_intent_mismatch")
        event_row.processed_at = current
        session.commit()
        logger.warning(
            "stripe event not applied purchase_id=%s event_id=%s "
            "result=payment_intent_mismatch",
            purchase.id,
            event_id,
        )
        return
    _fulfill_purchase(session, purchase.id, event_id, event_time, now=current)
