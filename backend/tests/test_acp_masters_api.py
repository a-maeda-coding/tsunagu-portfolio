"""ACPマスタAPI(GET /acp-themes・GET /acp-themes/{theme_id}/items)のテスト。

Firebaseへは接続せず、Token検証をFakeVerifierへ差し替える。DBは開発用DBに接続し、
db_sessionによりテストごとにロールバックする。seed済みの固定マスタの有無に
依存しないよう、テスト用のテーマ・項目を投入して確認する。
"""

from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_token_verifier
from app.clients.firebase import FirebaseUnavailableError, InvalidIdTokenError
from app.db.models import AcpItem, AcpTheme, User

VALID_TOKEN = "valid-token-for-test"
INVALID_TOKEN = "invalid-token-for-test"
UNAVAILABLE_TOKEN = "unavailable-token-for-test"
UNSYNCED_TOKEN = "unsynced-token-for-test"
FIREBASE_UID = "test-firebase-uid-acp-masters-001"
# DBユーザーが存在しない(POST /me/sync前の)firebase_uid
UNSYNCED_FIREBASE_UID = "test-firebase-uid-acp-masters-002"

AUTH_REQUIRED = {
    "error": {"code": "AUTHENTICATION_REQUIRED", "message": "認証が必要です。"}
}


class FakeVerifier:
    def verify(self, id_token: str) -> str:
        if id_token == VALID_TOKEN:
            return FIREBASE_UID
        if id_token == UNSYNCED_TOKEN:
            return UNSYNCED_FIREBASE_UID
        if id_token == UNAVAILABLE_TOKEN:
            raise FirebaseUnavailableError("unavailable")
        raise InvalidIdTokenError("invalid")


@pytest.fixture
def client(make_app: Callable[..., FastAPI], db_session: Session) -> TestClient:
    db_session.add(User(firebase_uid=FIREBASE_UID))
    db_session.flush()
    app = make_app()
    app.dependency_overrides[get_token_verifier] = FakeVerifier
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app)


def auth(token: str = VALID_TOKEN) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_theme_with_items(db_session: Session) -> AcpTheme:
    """sort_orderとIDの順序が異なるテーマ・項目を投入する。"""
    theme = AcpTheme(id=902, code="test_theme_902", name="テストテーマ", sort_order=902)
    db_session.add(theme)
    db_session.flush()
    db_session.add_all(
        [
            AcpItem(
                id=903,
                theme_id=902,
                code="test_item_903",
                name="2番目の項目",
                item_type="subtopic",
                sort_order=2,
            ),
            AcpItem(
                id=904,
                theme_id=902,
                code="test_item_904",
                name="1番目の項目",
                item_type="subtopic",
                sort_order=1,
            ),
        ]
    )
    db_session.flush()
    return theme


# --- GET /acp-themes ---


def test_list_themes_returns_themes_ordered_by_sort_order(client, db_session):
    db_session.add_all(
        [
            AcpTheme(id=911, code="test_theme_911", name="後のテーマ", sort_order=912),
            AcpTheme(id=912, code="test_theme_912", name="先のテーマ", sort_order=911),
        ]
    )
    db_session.flush()

    response = client.get("/api/v1/acp-themes", headers=auth())

    assert response.status_code == 200
    themes = response.json()["themes"]
    assert [t["sort_order"] for t in themes] == sorted(t["sort_order"] for t in themes)
    expected_count = len(db_session.scalars(select(AcpTheme)).all())
    assert len(themes) == expected_count
    test_themes = [t for t in themes if t["id"] in (911, 912)]
    assert test_themes == [
        {"id": 912, "code": "test_theme_912", "name": "先のテーマ", "sort_order": 911},
        {"id": 911, "code": "test_theme_911", "name": "後のテーマ", "sort_order": 912},
    ]


def test_list_themes_requires_authentication(client):
    response = client.get("/api/v1/acp-themes")

    assert response.status_code == 401
    assert response.json() == AUTH_REQUIRED


def test_list_themes_rejects_invalid_token(client):
    response = client.get("/api/v1/acp-themes", headers=auth(INVALID_TOKEN))

    assert response.status_code == 401
    assert response.json() == AUTH_REQUIRED


def test_list_themes_returns_404_when_user_not_synced(client):
    response = client.get("/api/v1/acp-themes", headers=auth(UNSYNCED_TOKEN))

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_list_themes_returns_500_when_firebase_unavailable(client):
    response = client.get("/api/v1/acp-themes", headers=auth(UNAVAILABLE_TOKEN))

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"


# --- GET /acp-themes/{theme_id}/items ---


def test_list_items_returns_theme_and_items_ordered_by_sort_order(client, db_session):
    theme = _create_theme_with_items(db_session)

    response = client.get(f"/api/v1/acp-themes/{theme.id}/items", headers=auth())

    assert response.status_code == 200
    assert response.json() == {
        "theme": {"id": 902, "code": "test_theme_902", "name": "テストテーマ"},
        "items": [
            {
                "id": 904,
                "code": "test_item_904",
                "name": "1番目の項目",
                "item_type": "subtopic",
                "sort_order": 1,
            },
            {
                "id": 903,
                "code": "test_item_903",
                "name": "2番目の項目",
                "item_type": "subtopic",
                "sort_order": 2,
            },
        ],
    }


def test_list_items_returns_only_items_of_the_theme(client, db_session):
    _create_theme_with_items(db_session)
    db_session.add(
        AcpTheme(id=905, code="test_theme_905", name="別テーマ", sort_order=905)
    )
    db_session.flush()
    db_session.add(
        AcpItem(
            id=906,
            theme_id=905,
            code="test_step_906",
            name="別テーマのSTEP",
            item_type="step",
            sort_order=1,
        )
    )
    db_session.flush()

    response = client.get("/api/v1/acp-themes/905/items", headers=auth())

    assert response.status_code == 200
    body = response.json()
    assert body["theme"]["id"] == 905
    assert [item["id"] for item in body["items"]] == [906]
    assert body["items"][0]["item_type"] == "step"


def test_list_items_returns_empty_list_when_theme_has_no_items(client, db_session):
    db_session.add(
        AcpTheme(id=907, code="test_theme_907", name="項目なし", sort_order=907)
    )
    db_session.flush()

    response = client.get("/api/v1/acp-themes/907/items", headers=auth())

    assert response.status_code == 200
    assert response.json()["items"] == []


@pytest.mark.parametrize("theme_id", [999, 0, -1, 32768, 2**40])
def test_list_items_returns_404_when_theme_not_found(client, theme_id):
    response = client.get(f"/api/v1/acp-themes/{theme_id}/items", headers=auth())

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


@pytest.mark.parametrize("theme_id", ["abc", "1.5"])
def test_list_items_returns_422_when_theme_id_is_not_integer(client, theme_id):
    response = client.get(f"/api/v1/acp-themes/{theme_id}/items", headers=auth())

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_list_items_requires_authentication(client, db_session):
    theme = _create_theme_with_items(db_session)

    response = client.get(f"/api/v1/acp-themes/{theme.id}/items")

    assert response.status_code == 401
    assert response.json() == AUTH_REQUIRED
