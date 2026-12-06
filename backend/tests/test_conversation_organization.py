"""POST /conversation-sessions/{session_id}/organize のテスト(Issue #64)。

外部LLM(OpenRouter)・Redisは呼び出さない。generate_organization・
check_and_incrementをモックし、AI整理中ロックはメモリ上のFakeRedisで確認する。
Firebaseへも接続せず、Token検証をFakeVerifierへ差し替える。データはすべて架空。

AI処理中の原文更新の競合テスト(test_concurrent_reflection_update_...)だけは、
別接続からの更新を再現するため、専用にSessionLocal()でcommitしてデータを用意し、
最後に削除する(test_conversation_sessions_service.pyの競合テストと同じ方針)。
"""

import uuid
from collections.abc import Callable
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis import ConnectionError as RedisConnectionError
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_token_verifier
from app.clients.firebase import InvalidIdTokenError
from app.clients.openrouter import LLMConfigError, LLMConnectionError, LLMResponseError
from app.core.exceptions import AppError
from app.db.models import AcpItem, AcpTheme, ConversationSession, Person, User
from app.db.session import SessionLocal
from app.services import conversation_sessions
from app.services.ai.schemas import OrganizationCandidate
from app.services.conversation_organization import (
    _lock_key,
    organize_session,
    to_draft_candidates,
)
from app.services.rate_limit import RateLimitExceededError, RateLimitUnavailableError

VALID_TOKEN = "valid-token-for-test"
OTHER_TOKEN = "other-token-for-test"
FIREBASE_UID = "test-firebase-uid-organization-001"
OTHER_FIREBASE_UID = "test-firebase-uid-organization-002"
NOTE = (
    "母は「できれば家で暮らしたいかな」と話していた。"
    "畑の様子も気になっているのかな、と感じた。"
)

_CANDIDATES = [
    OrganizationCandidate(
        text="できれば家で暮らしたいかな",
        category="person_words",
        source_type="direct_quote",
    ),
    OrganizationCandidate(
        text="畑の様子も気になっているのかな、と感じた",
        category="family_insight",
        source_type=None,
    ),
    OrganizationCandidate(
        text="架空のどちらとも言えない内容", category="uncertain", source_type=None
    ),
]


@pytest.fixture(autouse=True)
def allow_recording_for_existing_organization_tests(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """既存のAI整理契約テストでは、#88の利用資格判定を分離する。"""
    monkeypatch.setattr(
        "app.services.conversation_organization.require_recording_access",
        lambda *_args, **_kwargs: None,
    )
    monkeypatch.setattr(
        "app.services.conversation_sessions.require_recording_access",
        lambda *_args, **_kwargs: None,
    )


class FakeVerifier:
    def verify(self, id_token: str) -> str:
        if id_token == VALID_TOKEN:
            return FIREBASE_UID
        if id_token == OTHER_TOKEN:
            return OTHER_FIREBASE_UID
        raise InvalidIdTokenError("invalid")


class FakeRedis:
    """AI整理中ロックで使うSET NX・解放用evalだけを再現する。"""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}

    def set(self, key: str, value: str, nx: bool = False, ex: int | None = None):
        if nx and key in self.store:
            return None
        self.store[key] = value
        self.ttls[key] = ex
        return True

    def eval(self, script: str, numkeys: int, key: str, token: str) -> int:
        if self.store.get(key) == token:
            del self.store[key]
            return 1
        return 0


@pytest.fixture
def fake_redis(monkeypatch: pytest.MonkeyPatch) -> FakeRedis:
    redis = FakeRedis()
    monkeypatch.setattr(
        "app.services.conversation_organization.get_redis_client", lambda: redis
    )
    return redis


@pytest.fixture
def rate_limit(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock(return_value=None)
    monkeypatch.setattr(
        "app.services.conversation_organization.check_and_increment", mock
    )
    return mock


@pytest.fixture
def ai(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock(return_value=list(_CANDIDATES))
    monkeypatch.setattr(
        "app.services.conversation_organization.generate_organization", mock
    )
    return mock


@pytest.fixture
def client(
    make_app: Callable[..., FastAPI],
    db_session: Session,
    fake_redis: FakeRedis,
    rate_limit: MagicMock,
    ai: MagicMock,
) -> TestClient:
    app = make_app()
    app.dependency_overrides[get_token_verifier] = FakeVerifier
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app)


def auth(token: str = VALID_TOKEN) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def endpoint(session_id: uuid.UUID) -> str:
    return f"/api/v1/conversation-sessions/{session_id}/organize"


@pytest.fixture
def item(db_session: Session) -> AcpItem:
    db_session.add(
        AcpTheme(id=931, code="test_theme_931", name="テストテーマ", sort_order=931)
    )
    db_session.flush()
    item = AcpItem(
        id=931,
        theme_id=931,
        code="test_item_931",
        name="テスト項目",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item)
    db_session.flush()
    return item


def _create_session(
    db_session: Session,
    item: AcpItem,
    firebase_uid: str = FIREBASE_UID,
    current_stage: str = "reflection",
    **kwargs: object,
) -> ConversationSession:
    user = User(firebase_uid=firebase_uid)
    db_session.add(user)
    db_session.flush()
    person = Person(user_id=user.id, display_name="テスト本人", relationship="other")
    db_session.add(person)
    db_session.flush()
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=item.id,
        opening_phrase="架空の話しかけ方",
        current_stage=current_stage,
        **kwargs,
    )
    db_session.add(conversation_session)
    db_session.flush()
    return conversation_session


@pytest.fixture
def reflection_session(db_session: Session, item: AcpItem) -> ConversationSession:
    return _create_session(db_session, item, conversation_note="途中保存の原文")


def _reload(db_session: Session, session_id: uuid.UUID) -> ConversationSession:
    db_session.expire_all()
    return db_session.get(ConversationSession, session_id)


# --- 成功 ---


def test_organize_saves_candidates_and_moves_to_review(
    client, db_session, reflection_session, ai, fake_redis
):
    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["current_stage"] == "review"
    assert [
        (c["text"], c["category"], c["include_in_record"])
        for c in body["draft_candidates"]
    ] == [
        ("できれば家で暮らしたいかな", "person_words", True),
        ("畑の様子も気になっているのかな、と感じた", "family_insight", True),
        ("架空のどちらとも言えない内容", "uncertain", False),
    ]
    saved = _reload(db_session, reflection_session.id)
    assert saved.current_stage == "review"
    assert saved.conversation_note == NOTE
    assert saved.draft_candidates == body["draft_candidates"]
    # AIへは最新の原文を渡す
    assert ai.call_args.kwargs["conversation_note"] == NOTE
    # 処理後はロックを解放する
    assert fake_redis.store == {}


def test_draft_ids_are_unique_uuids_and_source_type_is_not_saved(
    client, db_session, reflection_session
):
    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    candidates = response.json()["draft_candidates"]
    draft_ids = [c["draft_id"] for c in candidates]
    assert len(set(draft_ids)) == len(draft_ids)
    for draft_id in draft_ids:
        uuid.UUID(draft_id)
    saved = _reload(db_session, reflection_session.id)
    assert all("source_type" not in c for c in saved.draft_candidates)


def test_zero_candidates_is_success(client, db_session, reflection_session, ai):
    ai.return_value = []

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 200
    assert response.json() == {"draft_candidates": [], "current_stage": "review"}
    saved = _reload(db_session, reflection_session.id)
    assert saved.draft_candidates == []
    assert saved.current_stage == "review"


def test_lock_ttl_is_set(client, reflection_session, ai, fake_redis):
    captured: dict[str, int | None] = {}

    def _capture(**kwargs):
        captured["ttl"] = fake_redis.ttls[_lock_key(reflection_session.id)]
        return []

    ai.side_effect = _capture

    client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert captured["ttl"] and captured["ttl"] > 30


# --- AI整理の失敗(原文は保持、stage・候補は変更しない) ---


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (LLMResponseError("invalid"), 502, "AI_ORGANIZATION_FAILED"),
        (LLMConnectionError("timeout"), 503, "AI_ORGANIZATION_FAILED"),
        (LLMConfigError("no key"), 500, "INTERNAL_SERVER_ERROR"),
    ],
)
def test_ai_failure_keeps_note_and_stage(
    client, db_session, item, ai, fake_redis, error, status, code
):
    previous = [
        {
            "draft_id": str(uuid.uuid4()),
            "text": "以前の候補",
            "category": "uncertain",
            "include_in_record": False,
        }
    ]
    conversation_session = _create_session(
        db_session, item, conversation_note="古い原文", draft_candidates=previous
    )
    ai.side_effect = error

    response = client.post(
        endpoint(conversation_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    saved = _reload(db_session, conversation_session.id)
    assert saved.conversation_note == NOTE
    assert saved.current_stage == "reflection"
    assert saved.draft_candidates == previous
    assert fake_redis.store == {}


def test_retry_after_failure_uses_new_note(client, db_session, reflection_session, ai):
    ai.side_effect = LLMResponseError("invalid")
    client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": "1回目の原文"},
        headers=auth(),
    )
    ai.side_effect = None
    ai.return_value = []

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": "修正した原文"},
        headers=auth(),
    )

    assert response.status_code == 200
    assert ai.call_args.kwargs["conversation_note"] == "修正した原文"
    assert _reload(db_session, reflection_session.id).conversation_note == (
        "修正した原文"
    )


# --- レート制限 ---


def test_rate_limit_exceeded_returns_429_without_calling_ai(
    client, db_session, reflection_session, rate_limit, ai
):
    rate_limit.side_effect = RateLimitExceededError(retry_after=42)

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
    assert response.headers["Retry-After"] == "42"
    ai.assert_not_called()
    saved = _reload(db_session, reflection_session.id)
    assert saved.conversation_note == NOTE
    assert saved.current_stage == "reflection"
    assert saved.draft_candidates is None


def test_rate_limit_unavailable_returns_503_without_calling_ai(
    client, db_session, reflection_session, rate_limit, ai
):
    rate_limit.side_effect = RateLimitUnavailableError("redis down")

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "AI_ORGANIZATION_FAILED"
    ai.assert_not_called()
    assert _reload(db_session, reflection_session.id).conversation_note == NOTE


def test_rate_limit_is_checked_after_note_is_saved(
    client, db_session, reflection_session, rate_limit
):
    observed: dict[str, str | None] = {}

    def _observe(user_id):
        observed["note"] = _reload(db_session, reflection_session.id).conversation_note

    rate_limit.side_effect = _observe

    client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert observed["note"] == NOTE


# --- 同時実行の排他制御 ---


def test_returns_409_ai_processing_while_locked(
    client, db_session, reflection_session, fake_redis, rate_limit, ai
):
    fake_redis.store[_lock_key(reflection_session.id)] = "other-request-token"

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 409
    assert response.json()["error"] == {
        "code": "AI_PROCESSING",
        "message": (
            "AIによる整理処理を実行中です。"
            "しばらくしてから現在の状態を確認してください。"
        ),
    }
    rate_limit.assert_not_called()
    ai.assert_not_called()
    # 後続Requestは原文も保存しない・他Requestのロックを解放しない
    assert _reload(db_session, reflection_session.id).conversation_note == (
        "途中保存の原文"
    )
    assert fake_redis.store == {_lock_key(reflection_session.id): "other-request-token"}


def test_redis_unavailable_for_lock_returns_503(
    client, reflection_session, fake_redis, ai, monkeypatch
):
    def _down(*args, **kwargs):
        raise RedisConnectionError("down")

    monkeypatch.setattr(fake_redis, "set", _down)

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "AI_ORGANIZATION_FAILED"
    ai.assert_not_called()


def test_session_discarded_during_ai_returns_404(
    client, db_session, reflection_session, ai, fake_redis
):
    def _discard(**kwargs):
        db_session.delete(_reload(db_session, reflection_session.id))
        db_session.flush()
        return list(_CANDIDATES)

    ai.side_effect = _discard

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 404
    assert fake_redis.store == {}


def test_note_changed_during_ai_returns_409_without_saving_candidates(
    client, db_session, reflection_session, ai, fake_redis
):
    # AIの応答待ち中に、PATCH .../reflectionで原文が更新された状態を再現する
    def _update_note(**kwargs):
        _reload(db_session, reflection_session.id).conversation_note = "更新後の原文"
        db_session.flush()
        return list(_CANDIDATES)

    ai.side_effect = _update_note

    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 409
    assert response.json()["error"] == {
        "code": "CONVERSATION_NOTE_CHANGED",
        "message": (
            "振り返りの内容が更新されたため、整理結果を保存しませんでした。"
            "最新の内容でもう一度整理してください。"
        ),
    }
    saved = _reload(db_session, reflection_session.id)
    assert saved.conversation_note == "更新後の原文"
    assert saved.current_stage == "reflection"
    assert saved.draft_candidates is None
    assert fake_redis.store == {}


def test_concurrent_reflection_update_rejects_stale_candidates(
    fake_redis, rate_limit, ai
):
    """organizeのAI処理中に、別接続がPATCH reflectionで原文を更新・commitした場合、
    古い原文から生成した候補を保存せず409となり、最新原文とstageが保たれること。

    (レビュー指摘・修正案)
    """
    theme_id = item_id = 9931
    setup_session = SessionLocal()
    try:
        user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
        setup_session.add(user)
        setup_session.flush()
        person = Person(
            user_id=user.id, display_name="テスト本人", relationship="other"
        )
        setup_session.add(person)
        setup_session.add(
            AcpTheme(
                id=theme_id,
                code="note_race_theme",
                name="原文競合検証用テーマ",
                sort_order=theme_id,
            )
        )
        setup_session.flush()
        setup_session.add(
            AcpItem(
                id=item_id,
                theme_id=theme_id,
                code="note_race_item",
                name="原文競合検証用項目",
                item_type="subtopic",
                sort_order=1,
            )
        )
        setup_session.flush()
        conversation_session = ConversationSession(
            person_id=person.id,
            selected_item_id=item_id,
            opening_phrase="架空の話しかけ方",
            current_stage="reflection",
        )
        setup_session.add(conversation_session)
        setup_session.commit()
        session_id = conversation_session.id
        user_id = user.id
        person_id = person.id
    finally:
        setup_session.close()

    def _update_note_in_other_connection(**kwargs):
        # organizeが原文Aを保存・commitした後、AIの応答待ち中に別接続で原文Bを保存する
        session_b = SessionLocal()
        try:
            conversation_sessions.save_reflection(
                session_b, session_id, user_id, "別画面で更新した原文"
            )
            session_b.commit()
        finally:
            session_b.close()
        return list(_CANDIDATES)

    ai.side_effect = _update_note_in_other_connection

    try:
        session_a = SessionLocal()
        try:
            with pytest.raises(AppError) as exc_info:
                organize_session(session_a, session_id, user_id, NOTE)
        finally:
            session_a.rollback()
            session_a.close()

        assert exc_info.value.status_code == 409
        assert exc_info.value.code.value == "CONVERSATION_NOTE_CHANGED"
        assert ai.call_args.kwargs["conversation_note"] == NOTE

        verify_session = SessionLocal()
        try:
            saved = verify_session.get(ConversationSession, session_id)
            assert saved.conversation_note == "別画面で更新した原文"
            assert saved.current_stage == "reflection"
            assert saved.draft_candidates is None
        finally:
            verify_session.close()
    finally:
        # 検証が失敗しても、commitしたテスト用データは必ず削除する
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

    assert fake_redis.store == {}


# --- 業務Validation ---


@pytest.mark.parametrize("stage", ["proposal", "review", "confirmation"])
def test_invalid_stage_returns_409(client, db_session, item, ai, fake_redis, stage):
    conversation_session = _create_session(
        db_session, item, current_stage=stage, conversation_note="既存の原文"
    )

    response = client.post(
        endpoint(conversation_session.id),
        json={"conversation_note": NOTE},
        headers=auth(),
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "INVALID_STAGE"
    ai.assert_not_called()
    saved = _reload(db_session, conversation_session.id)
    assert saved.conversation_note == "既存の原文"
    assert saved.current_stage == stage
    assert fake_redis.store == {}


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"conversation_note": None},
        {"conversation_note": ""},
        {"conversation_note": "   \n"},
        {"conversation_note": "あ" * 801},
        {"conversation_note": NOTE, "extra": "x"},
    ],
)
def test_invalid_note_returns_422(client, db_session, reflection_session, ai, body):
    response = client.post(endpoint(reflection_session.id), json=body, headers=auth())

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    ai.assert_not_called()
    assert _reload(db_session, reflection_session.id).conversation_note == (
        "途中保存の原文"
    )


def test_note_of_800_characters_is_accepted(client, reflection_session):
    response = client.post(
        endpoint(reflection_session.id),
        json={"conversation_note": "あ" * 800},
        headers=auth(),
    )

    assert response.status_code == 200


# --- 認証・認可 ---


def test_returns_404_when_session_not_found(client, reflection_session, ai):
    # reflection_sessionはログインユーザー(DBユーザー)を用意するために使う
    response = client.post(
        endpoint(uuid.uuid4()), json={"conversation_note": NOTE}, headers=auth()
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    ai.assert_not_called()


def test_returns_403_for_other_users_session(
    client, db_session, item, reflection_session, ai
):
    other = _create_session(db_session, item, firebase_uid=OTHER_FIREBASE_UID)

    response = client.post(
        endpoint(other.id), json={"conversation_note": NOTE}, headers=auth()
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"
    ai.assert_not_called()


def test_requires_authentication(client, reflection_session, ai):
    response = client.post(
        endpoint(reflection_session.id), json={"conversation_note": NOTE}
    )

    assert response.status_code == 401
    ai.assert_not_called()


# --- 候補変換 ---


def test_to_draft_candidates_sets_initial_values():
    drafts = to_draft_candidates(_CANDIDATES)

    assert [set(d) for d in drafts] == [
        {"draft_id", "text", "category", "include_in_record"}
    ] * 3
    assert [d["include_in_record"] for d in drafts] == [True, True, False]
