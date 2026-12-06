"""GET /me・POST /me/sync と、Firebase ID Tokenによる認証のテスト。

Firebaseへは接続せず、Token検証をFakeVerifierへ差し替える。DBは開発用DBに接続し、
db_sessionによりテストごとにロールバックする。
"""

import logging
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_token_verifier
from app.clients.firebase import FirebaseUnavailableError, InvalidIdTokenError
from app.db.models import User

VALID_TOKEN = "valid-token-for-test"
OTHER_TOKEN = "other-token-for-test"
INVALID_TOKEN = "invalid-token-for-test"
EXPIRED_TOKEN = "expired-token-for-test"
UNAVAILABLE_TOKEN = "unavailable-token-for-test"
FIREBASE_UID = "test-firebase-uid-me-001"
OTHER_FIREBASE_UID = "test-firebase-uid-me-002"


class FakeVerifier:
    def verify(self, id_token: str) -> str:
        if id_token == VALID_TOKEN:
            return FIREBASE_UID
        if id_token == OTHER_TOKEN:
            return OTHER_FIREBASE_UID
        if id_token == UNAVAILABLE_TOKEN:
            raise FirebaseUnavailableError("unavailable")
        raise InvalidIdTokenError("invalid")


@pytest.fixture
def client(make_app: Callable[..., FastAPI], db_session: Session) -> TestClient:
    app = make_app()
    app.dependency_overrides[get_token_verifier] = FakeVerifier
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app)


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def count_users(db_session: Session, firebase_uid: str) -> int:
    return db_session.scalar(
        select(func.count()).select_from(User).where(User.firebase_uid == firebase_uid)
    )


AUTH_REQUIRED = {
    "error": {"code": "AUTHENTICATION_REQUIRED", "message": "認証が必要です。"}
}


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": ""},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer "},
        {"Authorization": f"Basic {VALID_TOKEN}"},
        {"Authorization": VALID_TOKEN},
        auth(INVALID_TOKEN),
        auth(EXPIRED_TOKEN),
    ],
    ids=[
        "no-header",
        "empty",
        "scheme-only",
        "empty-token",
        "basic-scheme",
        "no-scheme",
        "invalid-token",
        "expired-token",
    ],
)
@pytest.mark.parametrize(
    ("method", "path"), [("GET", "/api/v1/me"), ("POST", "/api/v1/me/sync")]
)
def test_unauthenticated_requests_are_rejected_with_401(
    client: TestClient,
    db_session: Session,
    method: str,
    path: str,
    headers: dict[str, str],
) -> None:
    response = client.request(method, path, headers=headers)

    assert response.status_code == 401
    assert response.json() == AUTH_REQUIRED
    assert count_users(db_session, FIREBASE_UID) == 0


def test_token_is_not_written_to_logs_or_response(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG, logger="app")

    response = client.get("/api/v1/me", headers=auth(INVALID_TOKEN))

    assert response.status_code == 401
    assert INVALID_TOKEN not in response.text
    assert INVALID_TOKEN not in caplog.text
    # 認証失敗はWARNINGで識別できる(ログ設計3章)
    assert any(
        r.levelno == logging.WARNING and "AUTHENTICATION_REQUIRED" in r.getMessage()
        for r in caplog.records
    )


@pytest.mark.parametrize(
    ("method", "path"), [("GET", "/api/v1/me"), ("POST", "/api/v1/me/sync")]
)
def test_verification_unavailable_returns_500(
    client: TestClient, caplog: pytest.LogCaptureFixture, method: str, path: str
) -> None:
    response = client.request(method, path, headers=auth(UNAVAILABLE_TOKEN))

    assert response.status_code == 500
    assert response.json() == {
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "処理中にエラーが発生しました。",
        }
    }
    assert UNAVAILABLE_TOKEN not in caplog.text


def test_get_me_returns_404_before_sync(
    client: TestClient, db_session: Session
) -> None:
    response = client.get("/api/v1/me", headers=auth(VALID_TOKEN))

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    # GET /me は読み取り専用で、ユーザーを作成しない
    assert count_users(db_session, FIREBASE_UID) == 0


def test_sync_creates_user_then_returns_existing_user(
    client: TestClient, db_session: Session
) -> None:
    first = client.post("/api/v1/me/sync", headers=auth(VALID_TOKEN))
    second = client.post("/api/v1/me/sync", headers=auth(VALID_TOKEN))

    assert first.status_code == 201
    assert second.status_code == 200
    body = first.json()
    assert set(body) == {"id", "firebase_uid", "created_at"}
    assert body["firebase_uid"] == FIREBASE_UID
    assert second.json() == body
    assert count_users(db_session, FIREBASE_UID) == 1


def test_sync_returns_user_created_by_another_route(
    client: TestClient, db_session: Session
) -> None:
    # seed等で先に作成済みのユーザーは、新規作成せずにそのまま返す
    user = User(firebase_uid=FIREBASE_UID)
    db_session.add(user)
    db_session.flush()

    response = client.post("/api/v1/me/sync", headers=auth(VALID_TOKEN))

    assert response.status_code == 200
    assert response.json()["id"] == str(user.id)
    assert count_users(db_session, FIREBASE_UID) == 1


def test_get_me_returns_the_synced_user(client: TestClient) -> None:
    synced = client.post("/api/v1/me/sync", headers=auth(VALID_TOKEN)).json()

    response = client.get("/api/v1/me", headers=auth(VALID_TOKEN))

    assert response.status_code == 200
    assert response.json() == {"id": synced["id"], "firebase_uid": FIREBASE_UID}


def test_users_are_separated_by_firebase_uid(client: TestClient) -> None:
    mine = client.post("/api/v1/me/sync", headers=auth(VALID_TOKEN)).json()
    other = client.post("/api/v1/me/sync", headers=auth(OTHER_TOKEN)).json()

    assert mine["id"] != other["id"]
    me = client.get("/api/v1/me", headers=auth(OTHER_TOKEN)).json()
    assert me == {"id": other["id"], "firebase_uid": OTHER_FIREBASE_UID}


def test_sync_ignores_request_body(client: TestClient, db_session: Session) -> None:
    # Request Bodyは使わず、Tokenから得たfirebase_uidだけで同期する
    response = client.post(
        "/api/v1/me/sync",
        headers=auth(VALID_TOKEN),
        json={"firebase_uid": OTHER_FIREBASE_UID},
    )

    assert response.status_code == 201
    assert response.json()["firebase_uid"] == FIREBASE_UID
    assert count_users(db_session, OTHER_FIREBASE_UID) == 0
