"""本人プロフィール(persons)のendpoint(API設計7.2〜7.5節)。

判断・検証はapp.services.personsに委ね、ここではDependencyの解決と
commitの実行だけを行う。
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.exceptions import AppError, ErrorCode
from app.db.models import User
from app.schemas.persons import (
    PersonCreateRequest,
    PersonDetail,
    PersonListResponse,
    PersonUpdateRequest,
)
from app.services import persons as service

router = APIRouter()


@router.get("/persons", response_model=PersonListResponse)
def list_persons(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PersonListResponse:
    persons = service.list_persons(db, user.id)
    return PersonListResponse(persons=persons)


@router.get("/persons/{person_id}", response_model=PersonDetail)
def get_person(
    person_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PersonDetail:
    person = service.get_person(db, person_id, user.id)
    return PersonDetail.model_validate(person)


@router.post(
    "/persons", response_model=PersonDetail, status_code=status.HTTP_201_CREATED
)
def create_person(
    body: PersonCreateRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PersonDetail:
    person = service.create_person(db, user.id, body.display_name, body.relationship)
    db.commit()
    return PersonDetail.model_validate(person)


@router.patch("/persons/{person_id}", response_model=PersonDetail)
def update_person(
    person_id: uuid.UUID,
    body: PersonUpdateRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> PersonDetail:
    if "display_name" in body.model_fields_set and body.display_name is None:
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "display_nameにnullは指定できません。"
        )
    if "relationship" in body.model_fields_set and body.relationship is None:
        raise AppError(
            422, ErrorCode.VALIDATION_ERROR, "relationshipにnullは指定できません。"
        )

    person = service.update_person(
        db, person_id, user.id, body.display_name, body.relationship
    )
    db.commit()
    return PersonDetail.model_validate(person)
