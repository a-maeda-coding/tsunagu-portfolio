import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import PaymentPurchase, Person, User, UserPlanState


def create_user(session: Session) -> User:
    user = User(firebase_uid=f"payment-model-{uuid.uuid4()}")
    session.add(user)
    session.flush()
    return user


def create_purchase(session: Session, user: User, status: str) -> PaymentPurchase:
    purchase = PaymentPurchase(
        user_id=user.id,
        status=status,
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
    )
    session.add(purchase)
    session.flush()
    return purchase


def test_only_one_in_progress_purchase_per_user(db_session: Session) -> None:
    user = create_user(db_session)
    create_purchase(db_session, user, "creating")

    with pytest.raises(IntegrityError):
        create_purchase(db_session, user, "pending")


def test_fulfilled_purchase_requires_success_fields(db_session: Session) -> None:
    user = create_user(db_session)

    with pytest.raises(IntegrityError):
        create_purchase(db_session, user, "fulfilled")


def test_plan_state_cannot_reference_another_users_person(
    db_session: Session,
) -> None:
    first = create_user(db_session)
    second = create_user(db_session)
    person = Person(
        user_id=second.id, display_name="別利用者の架空本人", relationship="other"
    )
    db_session.add(person)
    db_session.flush()
    db_session.add(
        UserPlanState(
            user_id=first.id,
            selection_epoch=0,
            free_person_id=person.id,
            free_selection_epoch=0,
        )
    )

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_valid_fulfilled_purchase_and_same_user_references(db_session: Session) -> None:
    user = create_user(db_session)
    person = Person(user_id=user.id, display_name="架空本人", relationship="other")
    db_session.add(person)
    db_session.flush()
    purchase = create_purchase(db_session, user, "pending")
    paid_at = datetime(2026, 10, 6, tzinfo=UTC)
    purchase.status = "fulfilled"
    purchase.payment_success_event_id = "evt_valid_model"
    purchase.paid_at = paid_at
    purchase.valid_until = datetime(2027, 10, 6, tzinfo=UTC)
    purchase.fulfilled_at = paid_at
    db_session.add(
        UserPlanState(
            user_id=user.id,
            latest_purchase_id=purchase.id,
            selection_epoch=1,
            free_person_id=person.id,
            free_selection_epoch=0,
        )
    )

    db_session.flush()
