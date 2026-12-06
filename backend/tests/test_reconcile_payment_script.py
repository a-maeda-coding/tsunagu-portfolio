import uuid
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.db.models import PaymentPurchase, User, UserPlanState
from scripts.reconcile_payment import run


class NoCallGateway:
    def __getattr__(self, name: str):
        raise AssertionError(
            f"Stripe gateway must not be used during inspection: {name}"
        )


def create_purchase(session: Session, *, status: str) -> PaymentPurchase:
    user = User(firebase_uid=f"reconcile-script-{uuid.uuid4()}")
    session.add(user)
    session.flush()
    session.add(UserPlanState(user_id=user.id, selection_epoch=0))
    purchase = PaymentPurchase(
        user_id=user.id,
        status=status,
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
        first_create_attempt_at=datetime(2026, 10, 6, tzinfo=UTC),
        review_reason=("fixture_review" if status == "review_required" else None),
    )
    session.add(purchase)
    session.flush()
    return purchase


def test_default_mode_only_inspects_purchase(db_session: Session, capsys) -> None:
    purchase = create_purchase(db_session, status="review_required")

    result = run(db_session, NoCallGateway(), purchase.id, apply=False)

    output = capsys.readouterr().out
    db_session.refresh(purchase)
    assert result == 0
    assert purchase.status == "review_required"
    assert str(purchase.id) in output
    assert "照合は実行していません" in output


def test_apply_refuses_non_review_purchase(db_session: Session, capsys) -> None:
    purchase = create_purchase(db_session, status="pending")

    result = run(db_session, NoCallGateway(), purchase.id, apply=True)

    output = capsys.readouterr().out
    assert result == 1
    assert "review_requiredではない" in output
