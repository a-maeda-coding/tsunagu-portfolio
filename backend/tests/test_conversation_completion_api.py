"""途中会話の正式保存API(POST /conversation-sessions/{session_id}/complete)のテスト。

認証はtest_me.pyで確認済みのため、401以外はget_current_userを直接差し替える。
DBは開発用DBに接続し、db_sessionによりテストごとにロールバックする。
データはすべて架空。

実際にcommitが必要な確認(同時保存・保存失敗時の保持)は、
test_conversation_completion_service.pyで行う。
"""

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    Person,
    User,
)

THEME_ID = 951
ITEM_ID = 951
NOTE = "母は「できれば家で暮らしたいかな」と話していた。"


@pytest.fixture(autouse=True)
def allow_recording_for_existing_completion_tests(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """既存の正式保存契約テストでは、#88の利用資格判定を分離する。"""
    monkeypatch.setattr(
        "app.services.conversation_completion.require_recording_access",
        lambda *_args, **_kwargs: None,
    )


def _create_user(db_session: Session) -> User:
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    return user


def _create_person(db_session: Session) -> Person:
    user = _create_user(db_session)
    person = Person(user_id=user.id, display_name="テスト花子", relationship="mother")
    db_session.add(person)
    db_session.flush()
    return person


@pytest.fixture
def masters(db_session: Session) -> None:
    db_session.add(
        AcpTheme(id=THEME_ID, code="test_theme_951", name="テーマA", sort_order=951)
    )
    db_session.flush()
    db_session.add(
        AcpItem(
            id=ITEM_ID,
            theme_id=THEME_ID,
            code="test_item_951",
            name="項目A",
            item_type="subtopic",
            sort_order=1,
        )
    )
    db_session.flush()


def _candidate(
    text: str, category: str = "person_words", include_in_record: bool = True
) -> dict:
    return {
        "draft_id": str(uuid.uuid4()),
        "text": text,
        "category": category,
        "include_in_record": include_in_record,
    }


def _create_session(
    db_session: Session,
    person: Person,
    current_stage: str = "confirmation",
    conversation_note: str | None = NOTE,
    draft_candidates: list | None = None,
    follow_up_phrases: list[str] | None = None,
) -> ConversationSession:
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=ITEM_ID,
        opening_phrase="最近、庭で過ごす時間はどう？",
        follow_up_phrases=follow_up_phrases or [],
        conversation_note=conversation_note,
        draft_candidates=draft_candidates,
        current_stage=current_stage,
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


def _complete(client: TestClient, session_id: object):
    return client.post(f"/api/v1/conversation-sessions/{session_id}/complete")


def _owner_client(client_factory, db_session: Session, person: Person) -> TestClient:
    return client_factory(db_session.get(User, person.user_id))


def _records_for(db_session: Session, person: Person) -> list[ConversationRecord]:
    return list(
        db_session.scalars(
            select(ConversationRecord).where(ConversationRecord.person_id == person.id)
        )
    )


def _acp_records_of(db_session: Session, record_id: object) -> list[AcpRecord]:
    return list(
        db_session.scalars(
            select(AcpRecord)
            .where(AcpRecord.conversation_record_id == record_id)
            .order_by(AcpRecord.sort_order)
        )
    )


def _create_existing_record(
    db_session: Session,
    person: Person,
    source_session_id: uuid.UUID,
    invalidated_at: datetime | None = None,
) -> ConversationRecord:
    """すでに正式保存済みの記録(途中会話は削除済みの想定)を作る。"""
    record = ConversationRecord(
        source_session_id=source_session_id,
        person_id=person.id,
        selected_item_id=ITEM_ID,
        conversation_note="保存済みの振り返り",
        opening_phrase="保存済みの話しかけ方",
        follow_up_phrases=[],
        invalidated_at=invalidated_at,
    )
    db_session.add(record)
    db_session.flush()
    return record


# ---------- 正常系 ----------


def test_complete_creates_record_acp_records_and_deletes_session(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    candidates = [
        _candidate("ことばA", "person_words"),
        _candidate("除外される候補", "person_words", include_in_record=False),
        _candidate("気づきB", "family_insight"),
        _candidate("ことばC", "person_words"),
    ]
    conversation_session = _create_session(
        db_session,
        person,
        draft_candidates=candidates,
        follow_up_phrases=["どんなところが好きなの？"],
    )
    session_id = conversation_session.id
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, session_id)

    assert response.status_code == 201
    body = response.json()
    record = db_session.get(ConversationRecord, uuid.UUID(body["record_id"]))
    assert record is not None
    assert datetime.fromisoformat(body["created_at"]) == record.created_at
    # 途中会話の内容を、正式記録へ引き継ぐ
    assert record.source_session_id == session_id
    assert record.person_id == person.id
    assert record.selected_item_id == ITEM_ID
    assert record.conversation_note == NOTE
    assert record.opening_phrase == "最近、庭で過ごす時間はどう？"
    assert record.follow_up_phrases == ["どんなところが好きなの？"]
    assert record.invalidated_at is None
    # include_in_record = trueの候補だけを、配列順に1から採番して保存する
    acp_records = _acp_records_of(db_session, record.id)
    assert [(a.category, a.text, a.sort_order) for a in acp_records] == [
        ("person_words", "ことばA", 1),
        ("family_insight", "気づきB", 2),
        ("person_words", "ことばC", 3),
    ]
    # draft_idはacp_records.idへ引き継がない
    draft_ids = {c["draft_id"] for c in candidates}
    assert all(str(a.id) not in draft_ids for a in acp_records)
    # 途中会話は削除される
    assert db_session.get(ConversationSession, session_id) is None


def test_complete_with_reflection_only_creates_record_without_acp_records(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(db_session, person, draft_candidates=[])
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 201
    record_id = uuid.UUID(response.json()["record_id"])
    assert _acp_records_of(db_session, record_id) == []
    assert db_session.get(ConversationSession, conversation_session.id) is None


def test_complete_with_all_candidates_excluded_creates_no_acp_records(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        draft_candidates=[
            _candidate("使わない1", include_in_record=False),
            _candidate("使わない2", "family_insight", include_in_record=False),
        ],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 201
    assert _acp_records_of(db_session, uuid.UUID(response.json()["record_id"])) == []


def test_complete_allows_uncertain_candidate_when_not_included(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        draft_candidates=[
            _candidate("未分類", "uncertain", include_in_record=False),
            _candidate("ことば", "person_words"),
        ],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 201
    acp_records = _acp_records_of(db_session, uuid.UUID(response.json()["record_id"]))
    assert [(a.text, a.sort_order) for a in acp_records] == [("ことば", 1)]


def test_complete_accepts_note_of_exactly_800_characters(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, conversation_note="あ" * 800, draft_candidates=[]
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 201


# ---------- 二重保存の防止（再送） ----------


def test_complete_retry_returns_existing_record_with_200(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, draft_candidates=[_candidate("ことば")]
    )
    client = _owner_client(client_factory, db_session, person)

    first = _complete(client, conversation_session.id)
    second = _complete(client, conversation_session.id)

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json() == first.json()
    # 記録もACP記録も増えない
    records = _records_for(db_session, person)
    assert len(records) == 1
    assert len(_acp_records_of(db_session, records[0].id)) == 1


def test_complete_returns_409_when_existing_record_is_invalidated(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    source_session_id = uuid.uuid4()
    invalidated_at = datetime(2026, 9, 2, 10, 0, tzinfo=UTC)
    record = _create_existing_record(
        db_session, person, source_session_id, invalidated_at=invalidated_at
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, source_session_id)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "RECORD_INVALIDATED"
    # 取消を解除せず、新しい記録も作らず、途中会話も復活しない
    db_session.refresh(record)
    assert record.invalidated_at == invalidated_at
    assert len(_records_for(db_session, person)) == 1
    assert db_session.get(ConversationSession, source_session_id) is None


def test_complete_does_not_revive_invalidated_record_after_retry(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(db_session, person, draft_candidates=[])
    session_id = conversation_session.id
    client = _owner_client(client_factory, db_session, person)
    record_id = _complete(client, session_id).json()["record_id"]
    invalidated_at = datetime.now(UTC) + timedelta(seconds=1)
    record = db_session.get(ConversationRecord, uuid.UUID(record_id))
    record.invalidated_at = invalidated_at
    db_session.flush()

    response = _complete(client, session_id)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "RECORD_INVALIDATED"
    db_session.refresh(record)
    assert record.invalidated_at == invalidated_at
    assert len(_records_for(db_session, person)) == 1


# ---------- 認可・存在確認 ----------


def test_complete_returns_403_for_other_users_session(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(db_session, person, draft_candidates=[])
    client = client_factory(_create_user(db_session))

    response = _complete(client, conversation_session.id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"
    # 何も作られず、途中会話も残る
    assert _records_for(db_session, person) == []
    assert db_session.get(ConversationSession, conversation_session.id) is not None


def test_complete_returns_403_for_other_users_existing_record(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    source_session_id = uuid.uuid4()
    _create_existing_record(db_session, person, source_session_id)
    client = client_factory(_create_user(db_session))

    response = _complete(client, source_session_id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


def test_complete_returns_404_when_neither_session_nor_record_exists(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, uuid.uuid4())

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_complete_returns_422_when_session_id_invalid(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, "not-a-uuid")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_complete_requires_authentication(make_app, db_session, masters):
    person = _create_person(db_session)
    conversation_session = _create_session(db_session, person, draft_candidates=[])
    app = make_app()
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"


# ---------- 保存できない状態 ----------


@pytest.mark.parametrize("stage", ["proposal", "reflection", "review"])
def test_complete_returns_409_when_stage_is_not_confirmation(
    client_factory, db_session, masters, stage
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, current_stage=stage, draft_candidates=[]
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "INVALID_STAGE"
    assert _records_for(db_session, person) == []
    assert db_session.get(ConversationSession, conversation_session.id) is not None


@pytest.mark.parametrize("note", [None, "", "   ", "あ" * 801])
def test_complete_returns_422_when_note_is_invalid(
    client_factory, db_session, masters, note
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, conversation_note=note, draft_candidates=[]
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert _records_for(db_session, person) == []
    assert db_session.get(ConversationSession, conversation_session.id) is not None


def test_complete_returns_422_when_draft_candidates_are_missing(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(db_session, person, draft_candidates=None)
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert _records_for(db_session, person) == []


def test_complete_returns_422_when_uncertain_candidate_is_included(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        draft_candidates=[_candidate("未分類のまま", "uncertain")],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert _records_for(db_session, person) == []
    assert db_session.get(ConversationSession, conversation_session.id) is not None


def test_complete_returns_422_when_candidate_shape_is_invalid(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, draft_candidates=[{"text": "キーが足りない"}]
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert _records_for(db_session, person) == []


# ---------- ログ(ログ設計4.1・6・8章) ----------

SECRET_TEXT = "ひみつのことばXYZ"
_COMPLETE_LOGGER = "app.api.conversation_completion"


def _complete_log_messages(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == _COMPLETE_LOGGER]


def test_complete_logs_created_and_existing_without_sensitive_data(
    client_factory, db_session, masters, caplog
):
    caplog.set_level(logging.INFO, logger="app")
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, draft_candidates=[_candidate(SECRET_TEXT)]
    )
    session_id = conversation_session.id
    client = _owner_client(client_factory, db_session, person)

    first = _complete(client, session_id)
    second = _complete(client, session_id)

    assert first.status_code == 201
    assert second.status_code == 200
    # 新規作成と、保存済み結果の返却を、処理結果として識別できる
    assert _complete_log_messages(caplog) == [
        "conversation complete result=created",
        "conversation complete result=existing",
    ]
    # ACP本文・原文・各IDは、ログに含めない
    record_id = first.json()["record_id"]
    for secret in (SECRET_TEXT, NOTE, str(session_id), record_id):
        assert secret not in caplog.text


def test_complete_business_error_does_not_log_a_completion_result(
    client_factory, db_session, masters, caplog
):
    caplog.set_level(logging.INFO, logger="app")
    person = _create_person(db_session)
    conversation_session = _create_session(
        db_session, person, current_stage="review", draft_candidates=[]
    )
    client = _owner_client(client_factory, db_session, person)

    response = _complete(client, conversation_session.id)

    assert response.status_code == 409
    # 保存結果(created／existing／rollback)として、記録しない
    assert _complete_log_messages(caplog) == []
