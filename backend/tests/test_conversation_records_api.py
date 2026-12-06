"""正式な会話記録API(一覧・詳細・取消)のテスト。

対象:
- GET  /persons/{person_id}/conversation-records
- GET  /conversation-records/{record_id}
- POST /conversation-records/{record_id}/invalidate

認証はtest_me.pyで確認済みのため、401以外はget_current_userを直接差し替える。
DBは開発用DBに接続し、db_sessionによりテストごとにロールバックする。
データはすべて架空。created_atはトランザクション内で同じ値になるため明示する。
同時取消の行ロック競合は、test_conversation_records_service.pyで確認する。
"""

import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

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
    Person,
    User,
)

THEME_ID = 931
ITEM_ID = 931
BASE_TIME = datetime(2026, 9, 1, 10, 0, tzinfo=UTC)


def _create_user(db_session: Session) -> User:
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    return user


def _create_person(db_session: Session, user: User | None = None) -> Person:
    user = user or _create_user(db_session)
    person = Person(user_id=user.id, display_name="テスト花子", relationship="mother")
    db_session.add(person)
    db_session.flush()
    return person


@pytest.fixture
def masters(db_session: Session) -> None:
    db_session.add(
        AcpTheme(id=THEME_ID, code="test_theme_931", name="テーマA", sort_order=931)
    )
    db_session.flush()
    db_session.add(
        AcpItem(
            id=ITEM_ID,
            theme_id=THEME_ID,
            code="test_item_931",
            name="項目A",
            item_type="subtopic",
            sort_order=1,
        )
    )
    db_session.flush()


def _create_record(
    db_session: Session,
    person: Person,
    created_at: datetime = BASE_TIME,
    entries: list[tuple[str, str]] | None = None,
    invalidated_at: datetime | None = None,
    follow_up_phrases: list[str] | None = None,
) -> ConversationRecord:
    """会話記録1件と、そのacp_records(category, text)をsort_order順に作成する。"""
    record = ConversationRecord(
        source_session_id=uuid.uuid4(),
        person_id=person.id,
        selected_item_id=ITEM_ID,
        conversation_note="架空の振り返り",
        opening_phrase="架空の話しかけ方",
        follow_up_phrases=follow_up_phrases or [],
        created_at=created_at,
        invalidated_at=invalidated_at,
    )
    db_session.add(record)
    db_session.flush()
    db_session.add_all(
        [
            AcpRecord(
                conversation_record_id=record.id,
                category=category,
                text=text,
                sort_order=index,
            )
            for index, (category, text) in enumerate(entries or [], start=1)
        ]
    )
    db_session.flush()
    return record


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


def _list(client: TestClient, person_id: object, query: str = ""):
    return client.get(f"/api/v1/persons/{person_id}/conversation-records{query}")


def _detail(client: TestClient, record_id: object):
    return client.get(f"/api/v1/conversation-records/{record_id}")


def _invalidate(client: TestClient, record_id: object):
    return client.post(f"/api/v1/conversation-records/{record_id}/invalidate")


def _owner_client(client_factory, db_session: Session, person: Person) -> TestClient:
    return client_factory(db_session.get(User, person.user_id))


def _other_user_client(client_factory, db_session: Session) -> TestClient:
    return client_factory(_create_user(db_session))


# ---------- 一覧 ----------


def test_list_returns_records_newest_first_with_summary(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    older = _create_record(
        db_session, person, BASE_TIME, [("person_words", "古いことば")]
    )
    newer = _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=7),
        [
            ("person_words", "新しいことば1"),
            ("family_insight", "家族の気づき"),
            ("person_words", "新しいことば2"),
        ],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id)

    assert response.status_code == 200
    records = response.json()["records"]
    assert [r["id"] for r in records] == [str(newer.id), str(older.id)]
    assert records[0]["theme"] == {"id": THEME_ID, "name": "テーマA"}
    assert records[0]["selected_item"] == {"id": ITEM_ID, "name": "項目A"}
    # 家族の気づきは含めず、大切なことばだけをsort_order順に返す
    assert records[0]["person_words"] == ["新しいことば1", "新しいことば2"]
    assert records[0]["has_reflection_only"] is False
    assert datetime.fromisoformat(records[0]["created_at"]) == (
        BASE_TIME + timedelta(days=7)
    )
    # 一覧は最小データのみ。振り返り原文・会話提案は含めない
    assert "conversation_note" not in records[0]
    assert "conversation_suggestion" not in records[0]


def test_list_excludes_invalidated_and_other_persons_records(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    other_person = _create_person(db_session, db_session.get(User, person.user_id))
    expected = _create_record(db_session, person, BASE_TIME, [("person_words", "対象")])
    _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=1),
        [("person_words", "取消済み")],
        invalidated_at=BASE_TIME + timedelta(days=2),
    )
    _create_record(
        db_session,
        other_person,
        BASE_TIME + timedelta(days=3),
        [("person_words", "同じユーザーの別の本人")],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id)

    assert response.status_code == 200
    assert [r["id"] for r in response.json()["records"]] == [str(expected.id)]


def test_list_returns_empty_records_when_none(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id)

    assert response.status_code == 200
    assert response.json() == {"records": []}


def test_list_has_reflection_only_depends_on_all_acp_records(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    reflection_only = _create_record(db_session, person, BASE_TIME, [])
    family_only = _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=1),
        [("family_insight", "家族の気づきだけ")],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id)

    by_id = {r["id"]: r for r in response.json()["records"]}
    # ACP記録が0件の記録も一覧に含め、has_reflection_only=trueとする
    assert by_id[str(reflection_only.id)]["person_words"] == []
    assert by_id[str(reflection_only.id)]["has_reflection_only"] is True
    # 大切なことばがなくても、家族の気づきがあればfalse
    assert by_id[str(family_only.id)]["person_words"] == []
    assert by_id[str(family_only.id)]["has_reflection_only"] is False


def test_list_has_person_words_true_with_limit_returns_latest_matching_record(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    with_words = _create_record(
        db_session,
        person,
        BASE_TIME,
        [("person_words", "ことば1"), ("person_words", "ことば2")],
    )
    # より新しいが、大切なことばを含まない記録は対象外
    _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=1),
        [("family_insight", "家族の気づきだけ")],
    )
    _create_record(db_session, person, BASE_TIME + timedelta(days=2), [])
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id, "?has_person_words=true&limit=1")

    assert response.status_code == 200
    records = response.json()["records"]
    assert [r["id"] for r in records] == [str(with_words.id)]
    assert records[0]["person_words"] == ["ことば1", "ことば2"]


def test_list_limit_restricts_count_after_ordering(client_factory, db_session, masters):
    person = _create_person(db_session)
    for days in range(3):
        _create_record(
            db_session,
            person,
            BASE_TIME + timedelta(days=days),
            [("person_words", "x")],
        )
    latest = _create_record(
        db_session, person, BASE_TIME + timedelta(days=10), [("person_words", "最新")]
    )
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id, "?limit=2")

    assert response.status_code == 200
    records = response.json()["records"]
    assert len(records) == 2
    assert records[0]["id"] == str(latest.id)


def test_list_has_person_words_false_does_not_filter(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    _create_record(db_session, person, BASE_TIME, [])
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id, "?has_person_words=false")

    assert response.status_code == 200
    assert len(response.json()["records"]) == 1


@pytest.mark.parametrize(
    "query",
    ["?limit=0", "?limit=-1", "?limit=abc", "?limit=1.5", "?has_person_words=maybe"],
)
def test_list_returns_422_for_invalid_query(client_factory, db_session, masters, query):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, person.id, query)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_list_returns_403_for_other_users_person(client_factory, db_session, masters):
    person = _create_person(db_session)
    _create_record(db_session, person, BASE_TIME, [("person_words", "他人のことば")])
    client = _other_user_client(client_factory, db_session)

    response = _list(client, person.id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


def test_list_returns_404_when_person_not_found(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, uuid.uuid4())

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_list_returns_422_when_person_id_invalid(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _list(client, "not-a-uuid")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_list_requires_authentication(make_app, db_session, masters):
    person = _create_person(db_session)
    app = make_app()
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app)

    response = _list(client, person.id)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"


# ---------- 詳細 ----------


def test_detail_returns_categorized_records_and_suggestion(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    record = _create_record(
        db_session,
        person,
        BASE_TIME,
        [
            ("person_words", "ことば1"),
            ("family_insight", "気づき1"),
            ("person_words", "ことば2"),
        ],
        follow_up_phrases=["次の一歩1", "次の一歩2"],
    )
    client = _owner_client(client_factory, db_session, person)

    response = _detail(client, record.id)

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(record.id)
    # 記録がどの本人のものかを返す(Frontendが選択中の本人と照合する)
    assert body["person_id"] == str(person.id)
    assert datetime.fromisoformat(body["created_at"]) == BASE_TIME
    assert body["theme"] == {"id": THEME_ID, "name": "テーマA"}
    assert body["selected_item"] == {"id": ITEM_ID, "name": "項目A"}
    assert body["conversation_note"] == "架空の振り返り"
    # sort_orderは保存時の通し番号のまま返す(分類ごとに振り直さない)
    assert [(w["text"], w["sort_order"]) for w in body["person_words"]] == [
        ("ことば1", 1),
        ("ことば2", 3),
    ]
    assert [(w["text"], w["sort_order"]) for w in body["family_insights"]] == [
        ("気づき1", 2)
    ]
    assert body["conversation_suggestion"] == {
        "opening_phrase": "架空の話しかけ方",
        "follow_up_phrases": ["次の一歩1", "次の一歩2"],
    }


def test_detail_returns_empty_arrays_when_no_acp_records(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    record = _create_record(db_session, person, BASE_TIME, [])
    client = _owner_client(client_factory, db_session, person)

    response = _detail(client, record.id)

    assert response.status_code == 200
    body = response.json()
    assert body["person_words"] == []
    assert body["family_insights"] == []
    assert body["conversation_note"] == "架空の振り返り"
    assert body["conversation_suggestion"]["follow_up_phrases"] == []


def test_detail_returns_404_for_invalidated_record(client_factory, db_session, masters):
    person = _create_person(db_session)
    record = _create_record(
        db_session,
        person,
        BASE_TIME,
        [("person_words", "取消済み")],
        invalidated_at=BASE_TIME + timedelta(days=1),
    )
    client = _owner_client(client_factory, db_session, person)

    response = _detail(client, record.id)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_detail_returns_403_for_other_users_record(client_factory, db_session, masters):
    person = _create_person(db_session)
    record = _create_record(db_session, person, BASE_TIME, [("person_words", "他人")])
    client = _other_user_client(client_factory, db_session)

    response = _detail(client, record.id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


def test_detail_returns_404_when_record_not_found(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _detail(client, uuid.uuid4())

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_detail_returns_422_when_record_id_invalid(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _detail(client, "not-a-uuid")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_detail_requires_authentication(make_app, db_session, masters):
    person = _create_person(db_session)
    record = _create_record(db_session, person)
    app = make_app()
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app)

    response = _detail(client, record.id)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"


# ---------- 取消 ----------


def test_invalidate_sets_invalidated_at_and_hides_record(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    record = _create_record(db_session, person, BASE_TIME, [("person_words", "ことば")])
    client = _owner_client(client_factory, db_session, person)
    before = datetime.now(UTC)

    response = _invalidate(client, record.id)

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(record.id)
    invalidated_at = datetime.fromisoformat(body["invalidated_at"])
    assert invalidated_at >= before
    # 取消後は一覧・詳細の対象外になる(物理削除はしない)
    assert _list(client, person.id).json() == {"records": []}
    assert _detail(client, record.id).status_code == 404
    db_session.refresh(record)
    assert record.invalidated_at == invalidated_at


def test_invalidate_is_idempotent_and_keeps_first_timestamp(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    record = _create_record(db_session, person, BASE_TIME, [("person_words", "ことば")])
    client = _owner_client(client_factory, db_session, person)

    first = _invalidate(client, record.id)
    second = _invalidate(client, record.id)

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json() == first.json()


def test_invalidate_returns_existing_timestamp_for_already_invalidated_record(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    invalidated_at = BASE_TIME + timedelta(days=1)
    record = _create_record(
        db_session, person, BASE_TIME, [], invalidated_at=invalidated_at
    )
    client = _owner_client(client_factory, db_session, person)

    response = _invalidate(client, record.id)

    assert response.status_code == 200
    assert datetime.fromisoformat(response.json()["invalidated_at"]) == invalidated_at


def test_invalidate_returns_403_and_does_not_change_other_users_record(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    record = _create_record(db_session, person, BASE_TIME, [("person_words", "他人")])
    client = _other_user_client(client_factory, db_session)

    response = _invalidate(client, record.id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"
    db_session.refresh(record)
    assert record.invalidated_at is None


def test_invalidate_returns_404_when_record_not_found(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _invalidate(client, uuid.uuid4())

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_invalidate_returns_422_when_record_id_invalid(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    client = _owner_client(client_factory, db_session, person)

    response = _invalidate(client, "not-a-uuid")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_invalidate_requires_authentication(make_app, db_session, masters):
    person = _create_person(db_session)
    record = _create_record(db_session, person)
    app = make_app()
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app)

    response = _invalidate(client, record.id)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"
