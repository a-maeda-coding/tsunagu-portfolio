"""本人プロフィールAPIのテスト(GET一覧・GET詳細・POST・PATCH)。

認証は本テストの対象外のため、get_current_userを直接差し替える。DBは開発用DBに
接続し、db_sessionによりテストごとにロールバックする。
"""

import uuid
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import Person, User, UserPlanState


def _create_user(db_session: Session) -> User:
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    db_session.add(UserPlanState(user_id=user.id, selection_epoch=0))
    db_session.flush()
    return user


def _create_person(db_session: Session, user: User, **kwargs) -> Person:
    person = Person(
        user_id=user.id,
        display_name="テスト太郎",
        relationship="mother",
        **kwargs,
    )
    db_session.add(person)
    db_session.flush()
    return person


@pytest.fixture
def client_factory(
    make_app: Callable[..., FastAPI], db_session: Session
) -> Callable[[User], TestClient]:
    def _make(current_user: User) -> TestClient:
        app = make_app()
        app.dependency_overrides[get_db] = lambda: db_session
        app.dependency_overrides[get_current_user] = lambda: current_user
        return TestClient(app)

    return _make


def test_list_returns_own_persons(client_factory, db_session):
    user = _create_user(db_session)
    _create_person(db_session, user)
    client = client_factory(user)

    response = client.get("/api/v1/persons")

    assert response.status_code == 200
    assert len(response.json()["persons"]) == 1


def test_get_returns_person(client_factory, db_session):
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    client = client_factory(user)

    response = client.get(f"/api/v1/persons/{person.id}")

    assert response.status_code == 200
    assert response.json()["id"] == str(person.id)


def test_get_other_user_raises_403(client_factory, db_session):
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    other_user = _create_user(db_session)
    client = client_factory(other_user)

    response = client.get(f"/api/v1/persons/{person.id}")

    assert response.status_code == 403


def test_create_person_succeeds(client_factory, db_session):
    user = _create_user(db_session)
    client = client_factory(user)

    response = client.post(
        "/api/v1/persons",
        json={"display_name": "さちこ", "relationship": "mother"},
    )

    assert response.status_code == 201
    assert response.json()["display_name"] == "さちこ"


def test_create_person_missing_field_raises_422(client_factory, db_session):
    user = _create_user(db_session)
    client = client_factory(user)

    response = client.post("/api/v1/persons", json={"display_name": "さちこ"})

    assert response.status_code == 422


def test_update_person_updates_name(client_factory, db_session):
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/persons/{person.id}", json={"display_name": "新しい名前"}
    )

    assert response.status_code == 200
    assert response.json()["display_name"] == "新しい名前"


def test_update_person_empty_body_raises_422(client_factory, db_session):
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    client = client_factory(user)

    response = client.patch(f"/api/v1/persons/{person.id}", json={})

    assert response.status_code == 422


def test_update_person_explicit_null_display_name_raises_422(
    client_factory, db_session
):
    """display_nameを明示的にnullで送った場合、422になることを確認する。

    (レビュー指摘)

    省略時(bodyに含めない)は変更なしとして許可するが、明示的なnullは
    API設計4.5節により拒否する。
    """
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    client = client_factory(user)

    response = client.patch(f"/api/v1/persons/{person.id}", json={"display_name": None})

    assert response.status_code == 422


def test_update_person_explicit_null_relationship_raises_422(
    client_factory, db_session
):
    """relationshipを明示的にnullで送った場合、422になることを確認する。

    (レビュー指摘)
    """
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    client = client_factory(user)

    response = client.patch(f"/api/v1/persons/{person.id}", json={"relationship": None})

    assert response.status_code == 422


def test_update_person_omitted_field_still_allowed(client_factory, db_session):
    """項目を省略した場合(nullではない)は、引き続き変更なしとして許可される
    ことを確認する。

    (レビュー指摘、既存動作の回帰確認)
    """
    user = _create_user(db_session)
    person = _create_person(db_session, user)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/persons/{person.id}", json={"display_name": "新しい名前"}
    )

    assert response.status_code == 200
    assert response.json()["relationship"] == "mother"
