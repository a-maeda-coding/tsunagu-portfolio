"""add payment and plan state tables

Revision ID: 6f7a9c2d4e10
Revises: 3b01505f28b2
Create Date: 2026-10-06
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "6f7a9c2d4e10"
down_revision: Union[str, Sequence[str], None] = "3b01505f28b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_unique_constraint("uq_persons_user_id_id", "persons", ["user_id", "id"])
    op.create_table(
        "payment_purchases",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(), nullable=False),
        sa.Column("stripe_price_id", sa.String(), nullable=False),
        sa.Column("stripe_checkout_session_id", sa.String(), nullable=True),
        sa.Column("stripe_payment_intent_id", sa.String(), nullable=True),
        sa.Column("stripe_idempotency_key", sa.String(), nullable=False),
        sa.Column("checkout_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("payment_success_event_id", sa.String(), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("valid_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fulfilled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "checkout_request_params",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column("stripe_api_version", sa.String(), nullable=False),
        sa.Column("first_create_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_reason", sa.String(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("amount = 500", name="ck_payment_purchases_amount"),
        sa.CheckConstraint("currency = 'jpy'", name="ck_payment_purchases_currency"),
        sa.CheckConstraint(
            "status IN ('creating', 'open', 'pending', 'fulfilled', 'expired', "
            "'failed', 'review_required')",
            name="ck_payment_purchases_status",
        ),
        sa.CheckConstraint(
            "status <> 'fulfilled' OR "
            "(payment_success_event_id IS NOT NULL AND paid_at IS NOT NULL AND "
            "valid_until IS NOT NULL AND fulfilled_at IS NOT NULL AND "
            "valid_until > paid_at)",
            name="ck_payment_purchases_fulfilled_fields",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("payment_success_event_id"),
        sa.UniqueConstraint("stripe_checkout_session_id"),
        sa.UniqueConstraint("stripe_idempotency_key"),
        sa.UniqueConstraint("stripe_payment_intent_id"),
        sa.UniqueConstraint("user_id", "id", name="uq_payment_purchases_user_id_id"),
    )
    op.create_index(
        "uq_payment_purchases_one_in_progress_per_user",
        "payment_purchases",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text(
            "status IN ('creating', 'open', 'pending', 'review_required')"
        ),
    )
    op.create_table(
        "user_plan_states",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("latest_purchase_id", sa.UUID(), nullable=True),
        sa.Column(
            "selection_epoch", sa.BigInteger(), server_default="0", nullable=False
        ),
        sa.Column("free_person_id", sa.UUID(), nullable=True),
        sa.Column("free_selection_epoch", sa.BigInteger(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(free_person_id IS NULL AND free_selection_epoch IS NULL) OR "
            "(free_person_id IS NOT NULL AND free_selection_epoch IS NOT NULL)",
            name="ck_plan_free_person_pair",
        ),
        sa.CheckConstraint(
            "free_selection_epoch IS NULL OR "
            "(free_selection_epoch >= 0 AND free_selection_epoch <= selection_epoch)",
            name="ck_plan_free_selection_epoch",
        ),
        sa.CheckConstraint("selection_epoch >= 0", name="ck_plan_selection_epoch"),
        sa.ForeignKeyConstraint(
            ["user_id", "free_person_id"],
            ["persons.user_id", "persons.id"],
            name="fk_plan_free_person_same_user",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "latest_purchase_id"],
            ["payment_purchases.user_id", "payment_purchases.id"],
            name="fk_plan_latest_purchase_same_user",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.execute(
        sa.text(
            "INSERT INTO user_plan_states (user_id, selection_epoch) "
            "SELECT id, 0 FROM users ON CONFLICT (user_id) DO NOTHING"
        )
    )
    op.create_table(
        "stripe_webhook_events",
        sa.Column("event_id", sa.String(), nullable=False),
        sa.Column("event_type", sa.String(), nullable=False),
        sa.Column("stripe_object_id", sa.String(), nullable=False),
        sa.Column("purchase_id", sa.UUID(), nullable=False),
        sa.Column("event_created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "event_type IN ('checkout.session.completed', "
            "'payment_intent.succeeded', 'checkout.session.expired')",
            name="ck_stripe_webhook_events_type",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_id"], ["payment_purchases.id"], ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("event_id"),
    )


def downgrade() -> None:
    op.drop_table("stripe_webhook_events")
    op.drop_table("user_plan_states")
    op.drop_index(
        "uq_payment_purchases_one_in_progress_per_user",
        table_name="payment_purchases",
    )
    op.drop_table("payment_purchases")
    op.drop_constraint("uq_persons_user_id_id", "persons", type_="unique")
