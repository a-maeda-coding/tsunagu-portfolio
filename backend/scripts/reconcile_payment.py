"""Developer-only entry point for explicitly rechecking a quarantined payment.

Run from the backend container or another trusted backend environment. Stripe
credentials are read only through the existing process environment; they must
never be passed as command-line arguments.
"""

import argparse
import logging
import sys
import uuid

from sqlalchemy.orm import Session

from app.clients.stripe import StripeGateway
from app.core.config import load_settings
from app.core.exceptions import AppError
from app.core.logging import configure_logging
from app.db.models import PaymentPurchase
from app.db.session import SessionLocal
from app.services.payments import reconcile_purchase_for_developer

logger = logging.getLogger("app.scripts.reconcile_payment")


def _purchase_id(value: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            "内部購入IDはUUID形式で指定してください。"
        ) from exc


def _print_purchase(purchase: PaymentPurchase, *, prefix: str) -> None:
    print(
        f"{prefix}: purchase_id={purchase.id} status={purchase.status} "
        f"review_reason={purchase.review_reason or '-'}"
    )


def run(
    session: Session,
    gateway: StripeGateway,
    purchase_id: uuid.UUID,
    *,
    apply: bool,
) -> int:
    purchase = session.get(PaymentPurchase, purchase_id)
    if purchase is None:
        print(f"対象購入が見つかりません: purchase_id={purchase_id}")
        return 1
    _print_purchase(purchase, prefix="確認")
    if not apply:
        print("照合は実行していません。実行する場合は --apply を指定してください。")
        return 0
    if purchase.status != "review_required":
        print("対象はreview_requiredではないため、明示的な再照合を実行しません。")
        return 1

    logger.info(
        "developer payment reconciliation requested purchase_id=%s", purchase_id
    )
    try:
        plan = reconcile_purchase_for_developer(session, purchase_id, gateway)
    except AppError as exc:
        session.rollback()
        logger.warning(
            "developer payment reconciliation rejected purchase_id=%s code=%s",
            purchase_id,
            exc.code.value,
        )
        print(f"再照合に失敗しました: code={exc.code.value}")
        return 1
    except Exception as exc:
        session.rollback()
        logger.error(
            "developer payment reconciliation failed purchase_id=%s error_type=%s",
            purchase_id,
            type(exc).__name__,
        )
        print("再照合に失敗しました。Backendログを確認してください。")
        return 1

    refreshed = session.get(PaymentPurchase, purchase_id)
    if refreshed is None:
        print(f"再照合後の購入を確認できません: purchase_id={purchase_id}")
        return 1
    _print_purchase(refreshed, prefix="結果")
    print(f"plan={plan.plan.value} purchase_action={plan.purchase_action.value}")
    if refreshed.status == "review_required":
        print("安全に反映できなかったため、review_requiredを維持しました。")
        return 1
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="review_requiredの購入を通常と同じ検証処理で明示的に再照合します。"
    )
    parser.add_argument("purchase_id", type=_purchase_id, help="内部購入ID（UUID）")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Stripe照合と安全な状態反映を実行します。省略時はDB状態の確認だけです。",
    )
    args = parser.parse_args(argv)

    settings = load_settings()
    configure_logging(settings)
    gateway = StripeGateway(settings)
    with SessionLocal() as session:
        return run(session, gateway, args.purchase_id, apply=args.apply)


if __name__ == "__main__":
    sys.exit(main())
