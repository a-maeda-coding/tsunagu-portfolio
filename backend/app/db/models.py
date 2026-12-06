import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    firebase_uid: Mapped[str] = mapped_column(unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Person(Base):
    __tablename__ = "persons"
    __table_args__ = (
        CheckConstraint(
            "relationship IN ('mother', 'father', 'spouse', 'other')",
            name="ck_persons_relationship",
        ),
        UniqueConstraint("user_id", "id", name="uq_persons_user_id_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT")
    )
    display_name: Mapped[str] = mapped_column(String)
    relationship: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class AcpTheme(Base):
    __tablename__ = "acp_themes"
    __table_args__ = (
        CheckConstraint("sort_order >= 1", name="ck_acp_themes_sort_order"),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    code: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)
    sort_order: Mapped[int] = mapped_column(SmallInteger, unique=True)


class AcpItem(Base):
    __tablename__ = "acp_items"
    __table_args__ = (
        CheckConstraint(
            "item_type IN ('subtopic', 'step')", name="ck_acp_items_item_type"
        ),
        CheckConstraint("sort_order >= 1", name="ck_acp_items_sort_order"),
        UniqueConstraint(
            "theme_id", "sort_order", name="uq_acp_items_theme_sort_order"
        ),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    theme_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("acp_themes.id", ondelete="RESTRICT")
    )
    code: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)
    item_type: Mapped[str] = mapped_column(String)
    sort_order: Mapped[int] = mapped_column(SmallInteger)


class ConversationSession(Base):
    __tablename__ = "conversation_sessions"
    __table_args__ = (
        CheckConstraint(
            "current_stage IN ('proposal', 'reflection', 'review', 'confirmation')",
            name="ck_conversation_sessions_current_stage",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    person_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("persons.id", ondelete="RESTRICT"),
        unique=True,
    )
    selected_item_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("acp_items.id", ondelete="RESTRICT")
    )
    trigger: Mapped[Optional[str]] = mapped_column(Text)
    selected_past_record_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("acp_records.id", ondelete="RESTRICT")
    )
    opening_phrase: Mapped[str] = mapped_column(Text)
    follow_up_phrases: Mapped[list] = mapped_column(JSONB, default=list)
    conversation_note: Mapped[Optional[str]] = mapped_column(Text)
    draft_candidates: Mapped[Optional[list]] = mapped_column(JSONB)
    current_stage: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class ConversationRecord(Base):
    __tablename__ = "conversation_records"
    __table_args__ = (
        Index(
            "ix_conversation_records_person_id_created_at",
            "person_id",
            "created_at",
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    source_session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), unique=True
    )
    person_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("persons.id", ondelete="RESTRICT")
    )
    selected_item_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("acp_items.id", ondelete="RESTRICT")
    )
    conversation_note: Mapped[str] = mapped_column(Text)
    opening_phrase: Mapped[str] = mapped_column(Text)
    follow_up_phrases: Mapped[list] = mapped_column(JSONB, default=list)
    invalidated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class AcpRecord(Base):
    __tablename__ = "acp_records"
    __table_args__ = (
        CheckConstraint(
            "category IN ('person_words', 'family_insight')",
            name="ck_acp_records_category",
        ),
        CheckConstraint("sort_order >= 1", name="ck_acp_records_sort_order"),
        UniqueConstraint(
            "conversation_record_id", "sort_order", name="uq_acp_records_sort_order"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    conversation_record_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("conversation_records.id", ondelete="RESTRICT")
    )
    category: Mapped[str] = mapped_column(String)
    text: Mapped[str] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(SmallInteger)


class PaymentPurchase(Base):
    __tablename__ = "payment_purchases"
    __table_args__ = (
        CheckConstraint(
            "status IN ('creating', 'open', 'pending', 'fulfilled', 'expired', "
            "'failed', 'review_required')",
            name="ck_payment_purchases_status",
        ),
        CheckConstraint("amount = 500", name="ck_payment_purchases_amount"),
        CheckConstraint("currency = 'jpy'", name="ck_payment_purchases_currency"),
        CheckConstraint(
            "status <> 'fulfilled' OR "
            "(payment_success_event_id IS NOT NULL AND paid_at IS NOT NULL AND "
            "valid_until IS NOT NULL AND fulfilled_at IS NOT NULL AND "
            "valid_until > paid_at)",
            name="ck_payment_purchases_fulfilled_fields",
        ),
        UniqueConstraint("user_id", "id", name="uq_payment_purchases_user_id_id"),
        Index(
            "uq_payment_purchases_one_in_progress_per_user",
            "user_id",
            unique=True,
            postgresql_where=text(
                "status IN ('creating', 'open', 'pending', 'review_required')"
            ),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT")
    )
    status: Mapped[str] = mapped_column(String)
    amount: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String)
    stripe_price_id: Mapped[str] = mapped_column(String)
    stripe_checkout_session_id: Mapped[str | None] = mapped_column(String, unique=True)
    stripe_payment_intent_id: Mapped[str | None] = mapped_column(String, unique=True)
    stripe_idempotency_key: Mapped[str] = mapped_column(String, unique=True)
    checkout_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )
    payment_success_event_id: Mapped[str | None] = mapped_column(String, unique=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fulfilled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checkout_request_params: Mapped[dict] = mapped_column(JSONB)
    stripe_api_version: Mapped[str] = mapped_column(String)
    first_create_attempt_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )
    review_reason: Mapped[str | None] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class UserPlanState(Base):
    __tablename__ = "user_plan_states"
    __table_args__ = (
        CheckConstraint("selection_epoch >= 0", name="ck_plan_selection_epoch"),
        CheckConstraint(
            "(free_person_id IS NULL AND free_selection_epoch IS NULL) OR "
            "(free_person_id IS NOT NULL AND free_selection_epoch IS NOT NULL)",
            name="ck_plan_free_person_pair",
        ),
        CheckConstraint(
            "free_selection_epoch IS NULL OR "
            "(free_selection_epoch >= 0 AND free_selection_epoch <= selection_epoch)",
            name="ck_plan_free_selection_epoch",
        ),
        ForeignKeyConstraint(
            ["user_id", "free_person_id"],
            ["persons.user_id", "persons.id"],
            name="fk_plan_free_person_same_user",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["user_id", "latest_purchase_id"],
            ["payment_purchases.user_id", "payment_purchases.id"],
            name="fk_plan_latest_purchase_same_user",
            ondelete="RESTRICT",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    latest_purchase_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    selection_epoch: Mapped[int] = mapped_column(BigInteger, default=0)
    free_person_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    free_selection_epoch: Mapped[int | None] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class StripeWebhookEvent(Base):
    __tablename__ = "stripe_webhook_events"
    __table_args__ = (
        CheckConstraint(
            "event_type IN ('checkout.session.completed', "
            "'payment_intent.succeeded', 'checkout.session.expired')",
            name="ck_stripe_webhook_events_type",
        ),
    )

    event_id: Mapped[str] = mapped_column(String, primary_key=True)
    event_type: Mapped[str] = mapped_column(String)
    stripe_object_id: Mapped[str] = mapped_column(String)
    purchase_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("payment_purchases.id", ondelete="RESTRICT"),
    )
    event_created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
