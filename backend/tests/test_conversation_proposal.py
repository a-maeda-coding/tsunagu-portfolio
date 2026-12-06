"""POST /persons/{person_id}/conversation-sessions のテスト(Issue #63)。

外部LLM(OpenRouter)・Redisは呼び出さず、
app.services.conversation_proposal.generate_proposal・check_and_increment を
モックする。Firebaseへも接続せず、Token検証をFakeVerifierへ差し替える。
"""

import uuid
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_token_verifier
from app.clients.firebase import InvalidIdTokenError
from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    Person,
    User,
)
from app.services.ai.schemas import ProposalResponse

VALID_TOKEN = "valid-token-for-test"
OTHER_TOKEN = "other-token-for-test"
FIREBASE_UID = "test-firebase-uid-proposal-001"
OTHER_FIREBASE_UID = "test-firebase-uid-proposal-002"

_FIXED_PROPOSAL = ProposalResponse(
    opening_phrase="架空の話しかけ方",
    follow_up_phrases=["架空の次の一歩"],
)


class FakeVerifier:
    def verify(self, id_token: str) -> str:
        if id_token == VALID_TOKEN:
            return FIREBASE_UID
        if id_token == OTHER_TOKEN:
            return OTHER_FIREBASE_UID
        raise InvalidIdTokenError("invalid")


@pytest.fixture(autouse=True)
def mock_ai_and_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    # 既定では、レート制限は許可・AI呼び出しは固定の提案を返す(成功)とする。
    # 個別のエラーパターンを確認するテストでは、さらに上書きする
    monkeypatch.setattr(
        "app.services.conversation_proposal.check_and_increment", lambda user_id: None
    )
    monkeypatch.setattr(
        "app.services.conversation_proposal.generate_proposal",
        lambda **kwargs: _FIXED_PROPOSAL,
    )
    monkeypatch.setattr(
        "app.services.conversation_proposal.require_recording_access",
        lambda *_args, **_kwargs: None,
    )


@pytest.fixture
def client(make_app: Callable[..., FastAPI], db_session: Session) -> TestClient:
    app = make_app()
    app.dependency_overrides[get_token_verifier] = FakeVerifier
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app)


def auth(token: str = VALID_TOKEN) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def endpoint(person_id: uuid.UUID) -> str:
    return f"/api/v1/persons/{person_id}/conversation-sessions"


@pytest.fixture
def user(db_session: Session) -> User:
    user = User(firebase_uid=FIREBASE_UID)
    db_session.add(user)
    db_session.flush()
    return user


@pytest.fixture
def person(db_session: Session, user: User) -> Person:
    person = Person(user_id=user.id, display_name="テスト本人", relationship="other")
    db_session.add(person)
    db_session.flush()
    return person


@pytest.fixture
def theme(db_session: Session) -> AcpTheme:
    theme = AcpTheme(id=911, code="test_theme_911", name="テストテーマ", sort_order=911)
    db_session.add(theme)
    db_session.flush()
    return theme


@pytest.fixture
def other_theme(db_session: Session) -> AcpTheme:
    theme = AcpTheme(
        id=912, code="test_theme_912", name="別テストテーマ", sort_order=912
    )
    db_session.add(theme)
    db_session.flush()
    return theme


@pytest.fixture
def item(db_session: Session, theme: AcpTheme) -> AcpItem:
    item = AcpItem(
        id=911,
        theme_id=theme.id,
        code="test_item_911",
        name="テスト項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()
    return item


@pytest.fixture
def other_theme_item(db_session: Session, other_theme: AcpTheme) -> AcpItem:
    item = AcpItem(
        id=912,
        theme_id=other_theme.id,
        code="test_item_912",
        name="別テーマの項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()
    return item


def make_past_record(
    db_session: Session,
    *,
    person_id: uuid.UUID,
    item_id: int,
    category: str = "person_words",
    invalidated: bool = False,
) -> AcpRecord:
    conversation_record = ConversationRecord(
        source_session_id=uuid.uuid4(),
        person_id=person_id,
        selected_item_id=item_id,
        conversation_note="架空の振り返り",
        opening_phrase="架空の話しかけ方",
        follow_up_phrases=[],
        invalidated_at="2026-01-01T00:00:00+00:00" if invalidated else None,
    )
    db_session.add(conversation_record)
    db_session.flush()
    record = AcpRecord(
        conversation_record_id=conversation_record.id,
        category=category,
        text="架空の大切なことば",
        sort_order=1,
    )
    db_session.add(record)
    db_session.flush()
    return record


class TestAuthAndOwnership:
    def test_unauthenticated_request_is_rejected_with_401(
        self, client: TestClient, person: Person
    ) -> None:
        response = client.post(endpoint(person.id), json={"selected_item_id": 1})

        assert response.status_code == 401
        assert response.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"

    def test_missing_person_is_404(self, client: TestClient) -> None:
        response = client.post(
            endpoint(uuid.uuid4()), json={"selected_item_id": 1}, headers=auth()
        )

        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_other_users_person_is_403(
        self, client: TestClient, db_session: Session, person: Person
    ) -> None:
        db_session.add(User(firebase_uid=OTHER_FIREBASE_UID))
        db_session.flush()

        response = client.post(
            endpoint(person.id),
            json={"selected_item_id": 1},
            headers=auth(OTHER_TOKEN),
        )

        assert response.status_code == 403
        assert response.json()["error"]["code"] == "ACCESS_DENIED"


class TestValidation:
    def test_missing_selected_item_id_is_422(
        self, client: TestClient, person: Person
    ) -> None:
        response = client.post(endpoint(person.id), json={}, headers=auth())

        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    def test_trigger_over_200_chars_is_422(
        self, client: TestClient, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id),
            json={"selected_item_id": item.id, "trigger": "a" * 201},
            headers=auth(),
        )

        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    def test_invalid_past_record_uuid_is_422(
        self, client: TestClient, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id),
            json={"selected_item_id": item.id, "selected_past_record_id": "not-a-uuid"},
            headers=auth(),
        )

        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    def test_missing_item_is_404(self, client: TestClient, person: Person) -> None:
        response = client.post(
            endpoint(person.id), json={"selected_item_id": 32000}, headers=auth()
        )

        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_out_of_range_item_id_is_404(
        self, client: TestClient, person: Person
    ) -> None:
        response = client.post(
            endpoint(person.id), json={"selected_item_id": 40000}, headers=auth()
        )

        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"


class TestSuccess:
    def test_creates_session_with_fixed_proposal(
        self, client: TestClient, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id),
            json={"selected_item_id": item.id, "trigger": "架空のきっかけ"},
            headers=auth(),
        )

        assert response.status_code == 201
        body = response.json()
        assert body["person_id"] == str(person.id)
        assert body["selected_item_id"] == item.id
        assert body["current_stage"] == "proposal"
        assert body["opening_phrase"]
        assert isinstance(body["follow_up_phrases"], list)

    def test_blank_trigger_is_normalized_to_null(
        self, client: TestClient, db_session: Session, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id),
            json={"selected_item_id": item.id, "trigger": "   "},
            headers=auth(),
        )

        assert response.status_code == 201
        saved = db_session.get(ConversationSession, uuid.UUID(response.json()["id"]))
        assert saved.trigger is None

    def test_blank_trigger_over_200_chars_is_normalized_to_null(
        self, client: TestClient, db_session: Session, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id),
            json={"selected_item_id": item.id, "trigger": " " * 201},
            headers=auth(),
        )

        assert response.status_code == 201
        saved = db_session.get(ConversationSession, uuid.UUID(response.json()["id"]))
        assert saved.trigger is None

    def test_omitted_trigger_defaults_to_none(
        self, client: TestClient, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 201

    def test_valid_past_record_is_accepted(
        self, client: TestClient, db_session: Session, person: Person, item: AcpItem
    ) -> None:
        record = make_past_record(db_session, person_id=person.id, item_id=item.id)

        response = client.post(
            endpoint(person.id),
            json={
                "selected_item_id": item.id,
                "selected_past_record_id": str(record.id),
            },
            headers=auth(),
        )

        assert response.status_code == 201


class TestExistingSession:
    def test_second_request_is_409(
        self, client: TestClient, person: Person, item: AcpItem
    ) -> None:
        first = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )
        assert first.status_code == 201

        second = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert second.status_code == 409
        assert second.json()["error"]["code"] == "CONVERSATION_SESSION_EXISTS"


class TestRateLimit:
    def test_exceeded_is_429_with_retry_after(
        self,
        client: TestClient,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.services.rate_limit import RateLimitExceededError

        def _raise(user_id: uuid.UUID) -> None:
            raise RateLimitExceededError(retry_after=42)

        monkeypatch.setattr(
            "app.services.conversation_proposal.check_and_increment", _raise
        )

        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 429
        assert response.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
        assert response.headers["Retry-After"] == "42"

    def test_unavailable_is_503(
        self,
        client: TestClient,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.services.rate_limit import RateLimitUnavailableError

        def _raise(user_id: uuid.UUID) -> None:
            raise RateLimitUnavailableError("boom")

        monkeypatch.setattr(
            "app.services.conversation_proposal.check_and_increment", _raise
        )

        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 503
        assert response.json()["error"]["code"] == "AI_PROPOSAL_FAILED"

    def test_config_error_is_500(
        self,
        client: TestClient,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.services.rate_limit import RateLimitConfigError

        def _raise(user_id: uuid.UUID) -> None:
            raise RateLimitConfigError("boom")

        monkeypatch.setattr(
            "app.services.conversation_proposal.check_and_increment", _raise
        )

        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 500
        assert response.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"

    def test_session_is_not_created_when_rate_limited(
        self,
        client: TestClient,
        db_session: Session,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.services.rate_limit import RateLimitExceededError

        def _raise(user_id: uuid.UUID) -> None:
            raise RateLimitExceededError(retry_after=1)

        monkeypatch.setattr(
            "app.services.conversation_proposal.check_and_increment", _raise
        )

        client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        existing = db_session.scalars(select(ConversationSession)).all()
        assert existing == []


class TestAiFailure:
    def test_connection_error_is_503(
        self,
        client: TestClient,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.clients.openrouter import LLMConnectionError

        def _raise(**kwargs: object) -> None:
            raise LLMConnectionError("boom")

        monkeypatch.setattr(
            "app.services.conversation_proposal.generate_proposal", _raise
        )

        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 503
        assert response.json()["error"]["code"] == "AI_PROPOSAL_FAILED"

    def test_response_error_is_502(
        self,
        client: TestClient,
        db_session: Session,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.clients.openrouter import LLMResponseError

        def _raise(**kwargs: object) -> None:
            raise LLMResponseError("boom")

        monkeypatch.setattr(
            "app.services.conversation_proposal.generate_proposal", _raise
        )

        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 502
        assert response.json()["error"]["code"] == "AI_PROPOSAL_FAILED"
        # provider条件を満たすendpointがない場合等も、sessionは作成しない(#127)
        assert db_session.scalars(select(ConversationSession)).all() == []

    def test_config_error_is_500(
        self,
        client: TestClient,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.clients.openrouter import LLMConfigError

        def _raise(**kwargs: object) -> None:
            raise LLMConfigError("boom")

        monkeypatch.setattr(
            "app.services.conversation_proposal.generate_proposal", _raise
        )

        response = client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        assert response.status_code == 500
        assert response.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"

    def test_session_is_not_created_on_ai_failure(
        self,
        client: TestClient,
        db_session: Session,
        person: Person,
        item: AcpItem,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.clients.openrouter import LLMResponseError

        def _raise(**kwargs: object) -> None:
            raise LLMResponseError("boom")

        monkeypatch.setattr(
            "app.services.conversation_proposal.generate_proposal", _raise
        )

        client.post(
            endpoint(person.id), json={"selected_item_id": item.id}, headers=auth()
        )

        existing = db_session.scalars(select(ConversationSession)).all()
        assert existing == []


class TestPastRecordValidation:
    def test_missing_record_is_404(
        self, client: TestClient, person: Person, item: AcpItem
    ) -> None:
        response = client.post(
            endpoint(person.id),
            json={
                "selected_item_id": item.id,
                "selected_past_record_id": str(uuid.uuid4()),
            },
            headers=auth(),
        )

        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_other_persons_record_is_400(
        self,
        client: TestClient,
        db_session: Session,
        user: User,
        person: Person,
        item: AcpItem,
    ) -> None:
        other_person = Person(
            user_id=user.id, display_name="別の本人", relationship="other"
        )
        db_session.add(other_person)
        db_session.flush()
        record = make_past_record(
            db_session, person_id=other_person.id, item_id=item.id
        )

        response = client.post(
            endpoint(person.id),
            json={
                "selected_item_id": item.id,
                "selected_past_record_id": str(record.id),
            },
            headers=auth(),
        )

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "INVALID_PAST_RECORD"

    def test_family_insight_category_is_400(
        self, client: TestClient, db_session: Session, person: Person, item: AcpItem
    ) -> None:
        record = make_past_record(
            db_session,
            person_id=person.id,
            item_id=item.id,
            category="family_insight",
        )

        response = client.post(
            endpoint(person.id),
            json={
                "selected_item_id": item.id,
                "selected_past_record_id": str(record.id),
            },
            headers=auth(),
        )

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "INVALID_PAST_RECORD"

    def test_invalidated_record_is_400(
        self, client: TestClient, db_session: Session, person: Person, item: AcpItem
    ) -> None:
        record = make_past_record(
            db_session, person_id=person.id, item_id=item.id, invalidated=True
        )

        response = client.post(
            endpoint(person.id),
            json={
                "selected_item_id": item.id,
                "selected_past_record_id": str(record.id),
            },
            headers=auth(),
        )

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "INVALID_PAST_RECORD"

    def test_different_theme_record_is_400(
        self,
        client: TestClient,
        db_session: Session,
        person: Person,
        item: AcpItem,
        other_theme_item: AcpItem,
    ) -> None:
        # 過去記録は別テーマの項目で選択されたもの
        record = make_past_record(
            db_session, person_id=person.id, item_id=other_theme_item.id
        )

        response = client.post(
            endpoint(person.id),
            json={
                "selected_item_id": item.id,
                "selected_past_record_id": str(record.id),
            },
            headers=auth(),
        )

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "INVALID_PAST_RECORD"
