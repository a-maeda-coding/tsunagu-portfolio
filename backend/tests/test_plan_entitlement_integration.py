"""Issue #88: 本人・途中会話APIとプラン利用資格の接続テスト。"""

import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    PaymentPurchase,
    Person,
    User,
    UserPlanState,
)
from app.db.session import SessionLocal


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


def _create_user_and_persons(
    db_session: Session, *, selected: bool = True
) -> tuple[User, Person, Person]:
    user = User(firebase_uid=f"entitlement-test-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    free_person = Person(
        user_id=user.id, display_name="架空本人A", relationship="mother"
    )
    restricted_person = Person(
        user_id=user.id, display_name="架空本人B", relationship="father"
    )
    db_session.add_all([free_person, restricted_person])
    db_session.flush()
    state = UserPlanState(user_id=user.id, selection_epoch=1)
    if selected:
        state.free_person_id = free_person.id
        state.free_selection_epoch = 1
    db_session.add(state)
    db_session.flush()
    return user, free_person, restricted_person


def _create_item(db_session: Session) -> AcpItem:
    theme_id = 9881
    db_session.add(
        AcpTheme(
            id=theme_id,
            code="entitlement_theme",
            name="利用資格テストテーマ",
            sort_order=theme_id,
        )
    )
    db_session.flush()
    item = AcpItem(
        id=theme_id,
        theme_id=theme_id,
        code="entitlement_item",
        name="利用資格テスト項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()
    return item


def _set_expired_family_plan(db_session: Session, user: User) -> None:
    now = datetime.now(UTC)
    purchase = PaymentPurchase(
        user_id=user.id,
        status="fulfilled",
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"entitlement-purchase-{uuid.uuid4()}",
        payment_success_event_id=f"entitlement-event-{uuid.uuid4()}",
        paid_at=now - timedelta(days=366),
        valid_until=now - timedelta(days=1),
        fulfilled_at=now - timedelta(days=366),
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
    )
    db_session.add(purchase)
    db_session.flush()
    state = db_session.get(UserPlanState, user.id)
    assert state is not None
    state.latest_purchase_id = purchase.id
    state.selection_epoch += 1
    state.free_person_id = None
    state.free_selection_epoch = None
    db_session.flush()


def _create_session(
    db_session: Session,
    person: Person,
    item: AcpItem,
    *,
    stage: str = "proposal",
) -> ConversationSession:
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=item.id,
        trigger="架空のきっかけ",
        opening_phrase="架空の話しかけ方",
        follow_up_phrases=["架空の次の一歩"],
        conversation_note="架空の振り返り",
        draft_candidates=[],
        current_stage=stage,
    )
    db_session.add(conversation_session)
    db_session.flush()
    return conversation_session


def test_summary_hides_body_and_reports_family_plan_required(
    client_factory, db_session
):
    user, _, restricted_person = _create_user_and_persons(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, restricted_person, item)
    client = client_factory(user)

    response = client.get(
        f"/api/v1/persons/{restricted_person.id}/conversation-session?view=summary"
    )

    assert response.status_code == 200
    response_body = response.json()
    assert response_body["has_session"] is True
    assert response_body["session_id"] == str(conversation_session.id)
    assert response_body["current_stage"] == "proposal"
    assert response_body["updated_at"] is not None
    assert response_body["recording_access"] == "family_plan_required"
    body = response.text
    assert "trigger" not in body
    assert "opening_phrase" not in body
    assert "conversation_note" not in body
    assert "draft_candidates" not in body


def test_summary_without_session_reports_selection_required(client_factory, db_session):
    user, _, restricted_person = _create_user_and_persons(db_session, selected=False)
    client = client_factory(user)

    response = client.get(
        f"/api/v1/persons/{restricted_person.id}/conversation-session?view=summary"
    )

    assert response.status_code == 200
    assert response.json() == {
        "has_session": False,
        "session_id": None,
        "current_stage": None,
        "updated_at": None,
        "recording_access": "select_free_person",
    }


def test_summary_rejects_other_users_person(client_factory, db_session):
    _, free_person, _ = _create_user_and_persons(db_session)
    other_user, _, _ = _create_user_and_persons(db_session)
    client = client_factory(other_user)

    response = client.get(
        f"/api/v1/persons/{free_person.id}/conversation-session?view=summary"
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


def test_summary_returns_not_found_for_missing_person(client_factory, db_session):
    user, _, _ = _create_user_and_persons(db_session)
    client = client_factory(user)

    response = client.get(
        f"/api/v1/persons/{uuid.uuid4()}/conversation-session?view=summary"
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_session_get_rejects_unknown_view(client_factory, db_session):
    user, free_person, _ = _create_user_and_persons(db_session)
    client = client_factory(user)

    response = client.get(
        f"/api/v1/persons/{free_person.id}/conversation-session?view=unknown"
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_concurrent_initial_person_registration_creates_only_one_free_person(
    make_app,
):
    firebase_uid = f"concurrent-entitlement-{uuid.uuid4()}"
    with SessionLocal() as setup_session:
        user = User(firebase_uid=firebase_uid)
        setup_session.add(user)
        setup_session.flush()
        user_id = user.id
        setup_session.add(UserPlanState(user_id=user_id, selection_epoch=0))
        setup_session.commit()
        setup_session.refresh(user)
        setup_session.expunge(user)

    barrier = Barrier(2)

    def register(display_name: str) -> tuple[int, dict]:
        app = make_app()
        app.dependency_overrides[get_current_user] = lambda: user
        with TestClient(app) as client:
            barrier.wait(timeout=5)
            response = client.post(
                "/api/v1/persons",
                json={"display_name": display_name, "relationship": "other"},
            )
            return response.status_code, response.json()

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(
                executor.map(register, ["同時登録の架空本人A", "同時登録の架空本人B"])
            )

        assert sorted(status for status, _ in results) == [201, 403]
        rejected = next(body for status, body in results if status == 403)
        assert rejected["error"]["code"] == "FAMILY_PLAN_REQUIRED"

        with SessionLocal() as verify_session:
            persons = list(
                verify_session.query(Person).filter(Person.user_id == user_id)
            )
            state = verify_session.get(UserPlanState, user_id)
            assert len(persons) == 1
            assert state is not None
            assert state.free_person_id == persons[0].id
            assert state.free_selection_epoch == state.selection_epoch == 0
    finally:
        with SessionLocal() as cleanup_session:
            state = cleanup_session.get(UserPlanState, user_id)
            if state is not None:
                state.free_person_id = None
                state.free_selection_epoch = None
                cleanup_session.flush()
            for person in cleanup_session.query(Person).filter(
                Person.user_id == user_id
            ):
                cleanup_session.delete(person)
            if state is not None:
                cleanup_session.delete(state)
            stored_user = cleanup_session.get(User, user_id)
            if stored_user is not None:
                cleanup_session.delete(stored_user)
            cleanup_session.commit()


@pytest.mark.parametrize(
    ("selected", "status", "code"),
    [
        (True, 403, "FAMILY_PLAN_REQUIRED"),
        (False, 409, "FREE_PERSON_SELECTION_REQUIRED"),
    ],
)
def test_full_session_rejects_unavailable_person_without_returning_body(
    client_factory, db_session, selected, status, code
):
    user, _, restricted_person = _create_user_and_persons(db_session, selected=selected)
    item = _create_item(db_session)
    _create_session(db_session, restricted_person, item)
    client = client_factory(user)

    response = client.get(
        f"/api/v1/persons/{restricted_person.id}/conversation-session"
    )

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert "opening_phrase" not in response.text
    assert "conversation_note" not in response.text


@pytest.mark.parametrize(
    ("method", "path_suffix", "body"),
    [
        ("patch", "/stage", {"current_stage": "reflection"}),
        ("patch", "/reflection", {"conversation_note": "更新しない原文"}),
        ("patch", "/draft", {"draft_candidates": []}),
        ("delete", "", None),
        ("post", "/organize", {"conversation_note": "更新しない原文"}),
    ],
)
@pytest.mark.parametrize(
    ("selected", "status", "code"),
    [
        (True, 403, "FAMILY_PLAN_REQUIRED"),
        (False, 409, "FREE_PERSON_SELECTION_REQUIRED"),
    ],
)
def test_conversation_writes_are_rejected_and_saved_session_is_preserved(
    client_factory,
    db_session,
    monkeypatch,
    method,
    path_suffix,
    body,
    selected,
    status,
    code,
):
    user, _, restricted_person = _create_user_and_persons(db_session, selected=selected)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, restricted_person, item)
    session_id = conversation_session.id
    client = client_factory(user)
    monkeypatch.setattr(
        "app.services.conversation_organization._acquire_lock",
        lambda _session_id: pytest.fail("利用不可時にAI整理へ進んだ"),
    )

    response = client.request(
        method,
        f"/api/v1/conversation-sessions/{session_id}{path_suffix}",
        json=body,
    )

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    db_session.expire_all()
    saved = db_session.get(ConversationSession, session_id)
    assert saved is not None
    assert saved.current_stage == "proposal"
    assert saved.conversation_note == "架空の振り返り"
    assert saved.draft_candidates == []


@pytest.mark.parametrize(
    ("selected", "status", "code"),
    [
        (True, 403, "FAMILY_PLAN_REQUIRED"),
        (False, 409, "FREE_PERSON_SELECTION_REQUIRED"),
    ],
)
def test_proposal_is_rejected_before_rate_limit_or_llm(
    client_factory, db_session, monkeypatch, selected, status, code
):
    user, _, restricted_person = _create_user_and_persons(db_session, selected=selected)
    item = _create_item(db_session)
    client = client_factory(user)
    monkeypatch.setattr(
        "app.services.conversation_proposal.check_and_increment",
        lambda _user_id: pytest.fail("利用不可時にレート制限へ進んだ"),
    )
    monkeypatch.setattr(
        "app.services.conversation_proposal.generate_proposal",
        lambda **_kwargs: pytest.fail("利用不可時にLLMへ進んだ"),
    )

    response = client.post(
        f"/api/v1/persons/{restricted_person.id}/conversation-sessions",
        json={"selected_item_id": item.id},
    )

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert (
        db_session.query(ConversationSession)
        .filter(ConversationSession.person_id == restricted_person.id)
        .count()
        == 0
    )


def test_free_person_can_continue_recording(client_factory, db_session):
    user, free_person, _ = _create_user_and_persons(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, free_person, item)
    client = client_factory(user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/stage",
        json={"current_stage": "reflection"},
    )

    assert response.status_code == 200
    assert response.json()["current_stage"] == "reflection"


def test_completed_record_retry_precedes_current_entitlement(
    client_factory, db_session
):
    user, _, restricted_person = _create_user_and_persons(db_session)
    item = _create_item(db_session)
    source_session_id = uuid.uuid4()
    record = ConversationRecord(
        source_session_id=source_session_id,
        person_id=restricted_person.id,
        selected_item_id=item.id,
        conversation_note="保存済みの架空の振り返り",
        opening_phrase="保存済みの架空の提案",
        follow_up_phrases=[],
    )
    db_session.add(record)
    db_session.flush()
    client = client_factory(user)

    response = client.post(
        f"/api/v1/conversation-sessions/{source_session_id}/complete"
    )

    assert response.status_code == 200
    assert response.json()["record_id"] == str(record.id)


def test_invalidated_record_retry_after_family_expiry_keeps_record_invalidated(
    client_factory, db_session
):
    user, _, restricted_person = _create_user_and_persons(db_session)
    _set_expired_family_plan(db_session, user)
    item = _create_item(db_session)
    source_session_id = uuid.uuid4()
    invalidated_at = datetime.now(UTC)
    record = ConversationRecord(
        source_session_id=source_session_id,
        person_id=restricted_person.id,
        selected_item_id=item.id,
        conversation_note="取消済みの架空の振り返り",
        opening_phrase="取消済みの架空の提案",
        follow_up_phrases=[],
        invalidated_at=invalidated_at,
    )
    db_session.add(record)
    db_session.flush()
    client = client_factory(user)

    response = client.post(
        f"/api/v1/conversation-sessions/{source_session_id}/complete"
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "RECORD_INVALIDATED"
    db_session.refresh(record)
    assert record.invalidated_at == invalidated_at


def test_other_users_session_returns_access_denied_before_entitlement_error(
    client_factory, db_session
):
    _, owner_person, _ = _create_user_and_persons(db_session)
    current_user, _, _ = _create_user_and_persons(db_session, selected=False)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, owner_person, item)
    client = client_factory(current_user)

    response = client.patch(
        f"/api/v1/conversation-sessions/{conversation_session.id}/stage",
        json={"current_stage": "reflection"},
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


@pytest.mark.parametrize(
    ("selected", "status", "code"),
    [
        (True, 403, "FAMILY_PLAN_REQUIRED"),
        (False, 409, "FREE_PERSON_SELECTION_REQUIRED"),
    ],
)
def test_new_completion_is_rejected_and_session_is_preserved(
    client_factory, db_session, selected, status, code
):
    user, _, restricted_person = _create_user_and_persons(db_session, selected=selected)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session, restricted_person, item, stage="confirmation"
    )
    session_id = conversation_session.id
    client = client_factory(user)

    response = client.post(f"/api/v1/conversation-sessions/{session_id}/complete")

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    db_session.expire_all()
    assert db_session.get(ConversationSession, session_id) is not None
    assert (
        db_session.query(ConversationRecord)
        .filter(ConversationRecord.source_session_id == session_id)
        .count()
        == 0
    )


def test_person_creation_api_rejects_free_user_with_existing_persons(
    client_factory, db_session
):
    user, _, _ = _create_user_and_persons(db_session)
    client = client_factory(user)

    response = client.post(
        "/api/v1/persons",
        json={"display_name": "追加しない架空本人", "relationship": "other"},
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FAMILY_PLAN_REQUIRED"
    assert db_session.query(Person).filter(Person.user_id == user.id).count() == 2


def test_restricted_person_keeps_profile_and_saved_record_operations(
    client_factory, db_session
):
    user, _, restricted_person = _create_user_and_persons(db_session)
    item = _create_item(db_session)
    record = ConversationRecord(
        source_session_id=uuid.uuid4(),
        person_id=restricted_person.id,
        selected_item_id=item.id,
        conversation_note="閲覧可能な架空の振り返り",
        opening_phrase="閲覧可能な架空の提案",
        follow_up_phrases=[],
    )
    db_session.add(record)
    db_session.flush()
    client = client_factory(user)

    profile_response = client.patch(
        f"/api/v1/persons/{restricted_person.id}",
        json={"display_name": "更新後の架空本人B"},
    )
    list_response = client.get(
        f"/api/v1/persons/{restricted_person.id}/conversation-records"
    )
    detail_response = client.get(f"/api/v1/conversation-records/{record.id}")
    invalidate_response = client.post(
        f"/api/v1/conversation-records/{record.id}/invalidate"
    )

    assert profile_response.status_code == 200
    assert profile_response.json()["display_name"] == "更新後の架空本人B"
    assert list_response.status_code == 200
    assert [entry["id"] for entry in list_response.json()["records"]] == [
        str(record.id)
    ]
    assert detail_response.status_code == 200
    assert detail_response.json()["id"] == str(record.id)
    assert invalidate_response.status_code == 200
    assert invalidate_response.json()["invalidated_at"] is not None


def test_restricted_person_can_fetch_past_words(client_factory, db_session):
    user, _, restricted_person = _create_user_and_persons(db_session)
    item = _create_item(db_session)
    record = ConversationRecord(
        source_session_id=uuid.uuid4(),
        person_id=restricted_person.id,
        selected_item_id=item.id,
        conversation_note="閲覧可能な架空の振り返り",
        opening_phrase="閲覧可能な架空の提案",
        follow_up_phrases=[],
    )
    db_session.add(record)
    db_session.flush()
    word = AcpRecord(
        conversation_record_id=record.id,
        category="person_words",
        text="閲覧可能な架空の大切なことば",
        sort_order=1,
    )
    db_session.add(word)
    db_session.flush()
    client = client_factory(user)

    response = client.get(
        f"/api/v1/persons/{restricted_person.id}/past-words?theme_id={item.theme_id}"
    )

    assert response.status_code == 200
    assert [entry["text"] for entry in response.json()["past_words"]] == [
        "閲覧可能な架空の大切なことば"
    ]
