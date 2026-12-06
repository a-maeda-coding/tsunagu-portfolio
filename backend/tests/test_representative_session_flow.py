"""#61: #63のsession作成結果を#59の取得・更新APIへ渡す代表ケース。"""

import uuid
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_token_verifier
from app.db.models import AcpItem, AcpTheme, ConversationSession, Person, User
from app.services.ai.schemas import ProposalResponse


class FakeVerifier:
    def verify(self, id_token: str) -> str:
        assert id_token == "fixture-token"
        return "fixture-user-61"


def test_proposal_session_can_be_saved_and_resumed(
    make_app: Callable[..., FastAPI],
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """作成→取得→stage更新→原文保存→再取得で同じsessionを扱う。"""
    user = User(firebase_uid="fixture-user-61")
    monkeypatch.setattr(
        "app.services.conversation_proposal.require_recording_access",
        lambda *_args, **_kwargs: None,
    )
    monkeypatch.setattr(
        "app.services.conversation_sessions.require_recording_access",
        lambda *_args, **_kwargs: None,
    )
    db_session.add(user)
    db_session.flush()
    person = Person(user_id=user.id, display_name="架空の本人", relationship="other")
    theme = AcpTheme(
        id=991, code="fixture_theme_61", name="架空のテーマ", sort_order=991
    )
    db_session.add_all([person, theme])
    db_session.flush()
    item = AcpItem(
        id=991,
        theme_id=theme.id,
        code="fixture_item_61",
        name="架空の項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()

    monkeypatch.setattr(
        "app.services.conversation_proposal.check_and_increment", lambda _user_id: None
    )
    monkeypatch.setattr(
        "app.services.conversation_proposal.generate_proposal",
        lambda **_kwargs: ProposalResponse(
            opening_phrase="架空の話しかけ方", follow_up_phrases=["架空の次の一歩"]
        ),
    )
    app = make_app()
    app.dependency_overrides[get_token_verifier] = FakeVerifier
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app)
    headers = {"Authorization": "Bearer fixture-token"}
    person_path = f"/api/v1/persons/{person.id}"

    before = client.get(f"{person_path}/conversation-session", headers=headers)
    assert before.status_code == 200
    assert before.json() == {"session": None}

    created = client.post(
        f"{person_path}/conversation-sessions",
        json={"selected_item_id": item.id},
        headers=headers,
    )
    assert created.status_code == 201
    session_id = created.json()["id"]

    proposal = client.get(f"{person_path}/conversation-session", headers=headers)
    assert proposal.status_code == 200
    assert proposal.json()["session"]["id"] == session_id
    assert proposal.json()["session"]["current_stage"] == "proposal"

    stage = client.patch(
        f"/api/v1/conversation-sessions/{session_id}/stage",
        json={"current_stage": "reflection"},
        headers=headers,
    )
    assert stage.status_code == 200

    saved = client.patch(
        f"/api/v1/conversation-sessions/{session_id}/reflection",
        json={"conversation_note": "架空の振り返り"},
        headers=headers,
    )
    assert saved.status_code == 200
    assert saved.json()["current_stage"] == "reflection"

    db_session.expire_all()
    resumed = client.get(f"{person_path}/conversation-session", headers=headers)
    assert resumed.status_code == 200
    session = resumed.json()["session"]
    assert session["id"] == session_id
    assert session["current_stage"] == "reflection"
    assert session["conversation_note"] == "架空の振り返り"
    assert session["opening_phrase"] == "架空の話しかけ方"
    assert session["follow_up_phrases"] == ["架空の次の一歩"]
    assert db_session.get(ConversationSession, uuid.UUID(session_id)) is not None
