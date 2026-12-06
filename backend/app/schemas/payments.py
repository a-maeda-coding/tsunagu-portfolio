import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field


class PlanName(StrEnum):
    FREE = "free"
    FAMILY = "family"


class PurchaseStatus(StrEnum):
    NONE = "none"
    CREATING = "creating"
    OPEN = "open"
    PENDING = "pending"
    FULFILLED = "fulfilled"
    EXPIRED = "expired"
    FAILED = "failed"
    REVIEW_REQUIRED = "review_required"


class PurchaseAction(StrEnum):
    CREATE = "create"
    RESUME = "resume"
    RETRY_CREATION = "retry_creation"
    RECHECK = "recheck"
    NONE = "none"


class RecordingAccess(StrEnum):
    ALLOWED = "allowed"
    SELECT_FREE_PERSON = "select_free_person"
    FAMILY_PLAN_REQUIRED = "family_plan_required"


class PlanStateResponse(BaseModel):
    plan: PlanName
    valid_from: datetime | None
    valid_until: datetime | None
    free_person_id: uuid.UUID | None
    selection_epoch: int
    free_person_selection_required: bool
    person_count: int
    can_add_person: bool
    purchase_id: uuid.UUID | None
    purchase_status: PurchaseStatus
    purchase_action: PurchaseAction


class FreePersonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    person_id: uuid.UUID
    selection_epoch: int = Field(ge=0)
    only_if_sole_person: bool = False


class PurchaseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    retry_purchase_id: uuid.UUID | None = None


class PurchaseResponse(BaseModel):
    purchase_id: uuid.UUID
    checkout_url: str


class WebhookResponse(BaseModel):
    received: bool
