"""Plan, purchase, reconciliation, and Stripe webhook endpoints (API 17.2)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import get_current_user, get_db, get_stripe_gateway
from app.clients.stripe import StripeGateway
from app.core.exceptions import AppError, ErrorCode
from app.db.models import User
from app.schemas.payments import (
    FreePersonRequest,
    PlanStateResponse,
    PurchaseRequest,
    PurchaseResponse,
    WebhookResponse,
)
from app.services import payments as service

router = APIRouter()


@router.get("/me/plan", response_model=PlanStateResponse)
def get_plan(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PlanStateResponse:
    return service.build_plan_state(db, user.id)


@router.put("/me/free-person", response_model=PlanStateResponse)
def put_free_person(
    body: FreePersonRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PlanStateResponse:
    result = service.select_free_person(
        db,
        user.id,
        body.person_id,
        body.selection_epoch,
        only_if_sole_person=body.only_if_sole_person,
    )
    db.commit()
    return result


@router.post(
    "/me/purchases",
    response_model=PurchaseResponse,
    responses={201: {"model": PurchaseResponse, "description": "新規作成"}},
)
def post_purchase(
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    gateway: Annotated[StripeGateway, Depends(get_stripe_gateway)],
    body: PurchaseRequest | None = None,
) -> PurchaseResponse:
    if (
        body is not None
        and "retry_purchase_id" in body.model_fields_set
        and body.retry_purchase_id is None
    ):
        raise AppError(
            422,
            ErrorCode.VALIDATION_ERROR,
            "retry_purchase_idにnullは指定できません。",
        )
    result = service.start_purchase(
        db,
        user.id,
        gateway,
        body.retry_purchase_id if body else None,
    )
    response.status_code = 201 if result.created else 200
    return result.response


@router.post("/me/purchases/{purchase_id}/reconcile", response_model=PlanStateResponse)
def post_reconcile(
    purchase_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    gateway: Annotated[StripeGateway, Depends(get_stripe_gateway)],
) -> PlanStateResponse:
    return service.reconcile_purchase(db, user.id, purchase_id, gateway)


@router.post("/webhooks/stripe", response_model=WebhookResponse)
async def post_stripe_webhook(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    gateway: Annotated[StripeGateway, Depends(get_stripe_gateway)],
    stripe_signature: Annotated[str | None, Header(alias="Stripe-Signature")] = None,
) -> WebhookResponse:
    payload = await request.body()
    await run_in_threadpool(
        service.process_webhook, db, gateway, payload, stripe_signature
    )
    return WebhookResponse(received=True)
