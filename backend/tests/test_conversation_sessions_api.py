"""途中会話APIのテスト(GET・PATCH stage・PATCH reflection・DELETE)。

認証は本テストの対象外のため、get_current_userを直接差し替える。DBは開発用DBに
接続し、db_sessionによりテストごとにロールバックする。
"""

import uuid
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import AcpItem, AcpTheme, ConversationSession, Person, User
from app.db.session import SessionLocal


@pytest.fixture(autouse=True)
def allow_recording_for_existing_session_api_tests(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """既存の途中会話API契約テストでは、#88の利用資格判定を分離する。"""
    monkeypatch.setattr(
        "app.services.conversation_sessions.require_recording_access",
        lambda *_args, **_kwargs: None,
    )


def _create_person(db_session: Session) -> Person:
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    person = Person(
        user_id=user.id,
        display_name="テスト太郎",
        relationship="mother",
    )
    db_session.add(person)
    db_session.flush()
    return person


def _create_item(db_session: Session) -> AcpItem:
    theme = AcpTheme(id=901, code="test_theme", name="テストテーマ", sort_order=901)
    db_session.add(theme)
    db_session.flush()
    item = AcpItem(
        id=901,
        theme_id=901,
        code="test_item",
        name="テスト項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()
    return item


def _create_session(
    db_session: Session,
    person: Person,
    item: AcpItem,
    current_stage="proposal",
    **kwargs,
) -> ConversationSession:
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=item.id,
        opening_phrase="話しかけ方",
        current_stage=current_stage,
        **kwargs,
    )
    db_session.add(conversation_session)
    db_session.flush()
    return conversation_session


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


def test_get_returns_null_when_no_session(client_factory, db_session):
    person = _create_person(db_session)
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.get(f"/api/v1/persons/{person.id}/conversation-session")

    assert response.status_code == 200
    assert response.json() == {"session": None}


def test_get_returns_existing_session(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item)
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.get(f"/api/v1/persons/{person.id}/conversation-session")

    assert response.status_code == 200
    body = response.json()
    assert body["session"]["id"] == str(conversation_session.id)
    assert body["session"]["current_stage"] == "proposal"


def test_get_other_user_person_raises_403(client_factory, db_session):
    person = _create_person(db_session)
    other_user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(other_user)
    db_session.flush()
    client = client_factory(other_user)

    response = client.get(f"/api/v1/persons/{person.id}/conversation-session")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


def test_patch_stage_updates(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/stage",
        json={"current_stage": "reflection"},
    )

    assert response.status_code == 200
    assert response.json()["current_stage"] == "reflection"


def test_patch_stage_disallowed_transition_raises_409(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/stage",
        json={"current_stage": "confirmation"},
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "INVALID_STAGE_TRANSITION"


def test_patch_stage_extra_field_raises_422(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/stage",
        json={"current_stage": "reflection", "unexpected": "value"},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_patch_reflection_saves_note(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "reflection")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/reflection",
        json={"conversation_note": "話していた内容"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["conversation_note"] == "話していた内容"
    assert body["current_stage"] == "reflection"


def test_patch_reflection_missing_field_raises_422(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "reflection")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/reflection",
        json={},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_patch_draft_saves_candidates(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)
    draft_id = str(uuid.uuid4())

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/draft",
        json={
            "draft_candidates": [
                {
                    "draft_id": draft_id,
                    "text": "候補の内容",
                    "category": "person_words",
                    "include_in_record": True,
                }
            ]
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["current_stage"] == "review"
    assert body["draft_candidates"][0]["draft_id"] == draft_id


def test_patch_draft_empty_list_ok(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/draft",
        json={"draft_candidates": []},
    )

    assert response.status_code == 200
    assert response.json()["draft_candidates"] == []


def test_patch_draft_wrong_stage_raises_409(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/draft",
        json={"draft_candidates": []},
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "INVALID_STAGE"


def test_patch_draft_missing_field_raises_422(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/draft",
        json={"draft_candidates": [{"draft_id": str(uuid.uuid4()), "text": "内容"}]},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_patch_stage_invalid_transition_keeps_stage_unchanged(
    client_factory, db_session
):
    """不正な遷移で409になった場合、current_stageが変わらないことを確認する。

    (レビュー指摘③の一部)
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/stage",
        json={"current_stage": "confirmation"},
    )

    assert response.status_code == 409
    db_session.expire(conversation_session)
    assert conversation_session.current_stage == "proposal"


def test_patch_reflection_commit_failure_preserves_prior_data(make_app):
    """commit失敗時に、成功(200)ではなくエラー応答になり、保存前の内容が
    (別Sessionから見ても)残ることを確認する。

    (レビュー指摘、Major3)

    db_sessionは全テスト共通の未commit取引のため、別接続からは対象行が
    そもそも存在しない扱いになり、保持の検証ができない。このテストだけは
    専用にSessionLocal()でcommitしてデータを用意し、アプリが使うSessionも
    実際にcommitできる専用のSessionLocal()に差し替える。
    """
    theme_id = 9902
    item_id = 9902

    setup_session = SessionLocal()
    try:
        user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
        setup_session.add(user)
        setup_session.flush()
        person = Person(
            user_id=user.id, display_name="テスト太郎", relationship="mother"
        )
        setup_session.add(person)
        setup_session.flush()
        theme = AcpTheme(
            id=theme_id,
            code="commit_fail_theme",
            name="commit失敗検証用テーマ",
            sort_order=theme_id,
        )
        setup_session.add(theme)
        setup_session.flush()
        item = AcpItem(
            id=item_id,
            theme_id=theme_id,
            code="commit_fail_item",
            name="commit失敗検証用項目",
            item_type="subtopic",
            sort_order=1,
        )
        setup_session.add(item)
        setup_session.flush()
        conversation_session = ConversationSession(
            person_id=person.id,
            selected_item_id=item_id,
            opening_phrase="話しかけ方",
            current_stage="reflection",
            conversation_note="元の内容",
        )
        setup_session.add(conversation_session)
        setup_session.flush()
        setup_session.commit()
        session_id = conversation_session.id
        user_id = user.id
        person_id = person.id
    finally:
        setup_session.close()

    try:
        app_session = SessionLocal()
        try:
            app_user = app_session.get(User, user_id)
            app = make_app()
            app.dependency_overrides[get_db] = lambda: app_session
            app.dependency_overrides[get_current_user] = lambda: app_user
            client = TestClient(app)

            def failing_commit():
                raise RuntimeError("simulated commit failure")

            app_session.commit = failing_commit

            response = client.patch(
                f"/api/v1/conversation-sessions/{session_id}/reflection",
                json={"conversation_note": "新しい内容"},
            )

            assert response.status_code == 500
        finally:
            app_session.rollback()
            app_session.close()

        verify_session = SessionLocal()
        try:
            saved = verify_session.get(ConversationSession, session_id)
            assert saved.conversation_note == "元の内容"
        finally:
            verify_session.close()
    finally:
        cleanup_session = SessionLocal()
        try:
            cleanup_session.execute(
                delete(ConversationSession).where(ConversationSession.id == session_id)
            )
            cleanup_session.execute(delete(Person).where(Person.id == person_id))
            cleanup_session.execute(delete(User).where(User.id == user_id))
            cleanup_session.execute(delete(AcpItem).where(AcpItem.id == item_id))
            cleanup_session.execute(delete(AcpTheme).where(AcpTheme.id == theme_id))
            cleanup_session.commit()
        finally:
            cleanup_session.close()


def test_delete_removes_session(client_factory, db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.delete(f"/api/v1/conversation-sessions/{conversation_session.id}")

    assert response.status_code == 204
    assert db_session.get(ConversationSession, conversation_session.id) is None


def test_delete_unknown_raises_404(client_factory, db_session):
    person = _create_person(db_session)
    user = db_session.get(User, person.user_id)
    client = client_factory(user)

    response = client.delete(f"/api/v1/conversation-sessions/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
