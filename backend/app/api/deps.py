"""endpointで使う共通のDependency。

- get_db: リクエスト単位のDB Session。commitは各Serviceが行う。
- get_firebase_uid: Bearer TokenをFirebaseで検証し、firebase_uidを返す。
  DBユーザーを必要としないため、POST /me/sync で使う。
- get_current_user: firebase_uidに対応するDBユーザーを返す。存在しなければ404。
"""

import logging
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.clients.firebase import (
    FirebaseTokenVerifier,
    FirebaseUnavailableError,
    InvalidIdTokenError,
)
from app.clients.stripe import StripeGateway
from app.core.exceptions import AppError, ErrorCode
from app.db.models import User
from app.db.session import SessionLocal
from app.services.users import get_user_by_firebase_uid

logger = logging.getLogger("app.api.auth")

# ヘッダーなし・Bearer以外の場合もAPI設計の401で返すため、auto_errorは使わない
_bearer = HTTPBearer(auto_error=False)


def get_db() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session


def get_token_verifier(request: Request) -> FirebaseTokenVerifier:
    return request.app.state.firebase_token_verifier


def get_stripe_gateway(request: Request) -> StripeGateway:
    return request.app.state.stripe_gateway


def get_firebase_uid(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    verifier: Annotated[FirebaseTokenVerifier, Depends(get_token_verifier)],
) -> str:
    if credentials is None:
        raise AppError(401, ErrorCode.AUTHENTICATION_REQUIRED)
    try:
        return verifier.verify(credentials.credentials)
    except InvalidIdTokenError:
        raise AppError(401, ErrorCode.AUTHENTICATION_REQUIRED) from None
    except FirebaseUnavailableError:
        # 鍵の設定不備・公開鍵の取得失敗はBackend側の問題として500にする。
        # 401にすると、一時的な障害でも利用者がログアウト扱いになるため。
        logger.error("firebase token verification unavailable")
        raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR) from None


def get_current_user(
    firebase_uid: Annotated[str, Depends(get_firebase_uid)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    user = get_user_by_firebase_uid(db, firebase_uid)
    if user is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    return user
