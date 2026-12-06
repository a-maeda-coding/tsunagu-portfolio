from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_firebase_uid
from app.db.models import User
from app.schemas.users import UserResponse, UserSyncResponse
from app.services.users import sync_user

router = APIRouter()


@router.get("/me", response_model=UserResponse)
def get_me(user: Annotated[User, Depends(get_current_user)]) -> User:
    return user


@router.post(
    "/me/sync",
    response_model=UserSyncResponse,
    responses={201: {"model": UserSyncResponse, "description": "新規作成"}},
)
def sync_me(
    response: Response,
    firebase_uid: Annotated[str, Depends(get_firebase_uid)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    user, created = sync_user(db, firebase_uid)
    response.status_code = 201 if created else 200
    return user
