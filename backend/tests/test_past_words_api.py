"""過去の「大切なことば」API(GET /persons/{person_id}/past-words)のテスト。

認証はtest_me.pyで確認済みのため、401以外はget_current_userを直接差し替える。
DBは開発用DBに接続し、db_sessionによりテストごとにロールバックする。
データはすべて架空。created_atはトランザクション内で同じ値になるため明示する。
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

THEME_ID = 921
OTHER_THEME_ID = 922
ITEM_ID = 921
OTHER_THEME_ITEM_ID = 922
BASE_TIME = datetime(2026, 9, 1, 10, 0, tzinfo=UTC)


def _create_person(db_session: Session) -> Person:
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    person = Person(user_id=user.id, display_name="テスト花子", relationship="mother")
    db_session.add(person)
    db_session.flush()
    return person


@pytest.fixture
def masters(db_session: Session) -> None:
    db_session.add_all(
        [
            AcpTheme(
                id=THEME_ID, code="test_theme_921", name="テーマA", sort_order=921
            ),
            AcpTheme(
                id=OTHER_THEME_ID, code="test_theme_922", name="テーマB", sort_order=922
            ),
        ]
    )
    db_session.flush()
    db_session.add_all(
        [
            AcpItem(
                id=ITEM_ID,
                theme_id=THEME_ID,
                code="test_item_921",
                name="項目A",
                item_type="subtopic",
                sort_order=1,
            ),
            AcpItem(
                id=OTHER_THEME_ITEM_ID,
                theme_id=OTHER_THEME_ID,
                code="test_item_922",
                name="項目B",
                item_type="subtopic",
                sort_order=1,
            ),
        ]
    )
    db_session.flush()


def _create_record(
    db_session: Session,
    person: Person,
    created_at: datetime,
    words: list[tuple[str, str]],
    item_id: int = ITEM_ID,
    invalidated_at: datetime | None = None,
) -> list[AcpRecord]:
    """会話記録1件と、そのacp_records(category, text)をsort_order順に作成する。"""
    conversation_record = ConversationRecord(
        source_session_id=uuid.uuid4(),
        person_id=person.id,
        selected_item_id=item_id,
        conversation_note="架空の振り返り",
        opening_phrase="架空の話しかけ方",
        follow_up_phrases=[],
        created_at=created_at,
        invalidated_at=invalidated_at,
    )
    db_session.add(conversation_record)
    db_session.flush()
    acp_records = [
        AcpRecord(
            conversation_record_id=conversation_record.id,
            category=category,
            text=text,
            sort_order=index,
        )
        for index, (category, text) in enumerate(words, start=1)
    ]
    db_session.add_all(acp_records)
    db_session.flush()
    return acp_records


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


def _get(client: TestClient, person_id: object, theme_id: object = THEME_ID):
    return client.get(f"/api/v1/persons/{person_id}/past-words?theme_id={theme_id}")


def test_returns_up_to_three_words_newest_record_first(
    client_factory, db_session, masters
):
    person = _create_person(db_session)
    older = _create_record(
        db_session,
        person,
        BASE_TIME,
        [("person_words", "古い1"), ("person_words", "古い2")],
    )
    newer = _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=7),
        [("person_words", "新しい1"), ("person_words", "新しい2")],
    )
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, person.id)

    assert response.status_code == 200
    past_words = response.json()["past_words"]
    assert [w["text"] for w in past_words] == ["新しい1", "新しい2", "古い1"]
    assert [w["id"] for w in past_words] == [
        str(newer[0].id),
        str(newer[1].id),
        str(older[0].id),
    ]
    assert datetime.fromisoformat(past_words[0]["recorded_at"]) == BASE_TIME + (
        timedelta(days=7)
    )
    assert datetime.fromisoformat(past_words[2]["recorded_at"]) == BASE_TIME


def test_excludes_records_not_matching_conditions(client_factory, db_session, masters):
    person = _create_person(db_session)
    other_person = _create_person(db_session)
    expected = _create_record(
        db_session, person, BASE_TIME, [("person_words", "対象のことば")]
    )
    # 家族の気づき
    _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=1),
        [("family_insight", "家族の気づき")],
    )
    # 取消済みの会話記録
    _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=2),
        [("person_words", "取消済み")],
        invalidated_at=BASE_TIME + timedelta(days=3),
    )
    # 別テーマ
    _create_record(
        db_session,
        person,
        BASE_TIME + timedelta(days=4),
        [("person_words", "別テーマ")],
        item_id=OTHER_THEME_ITEM_ID,
    )
    # 同じユーザーの別の本人
    _create_record(
        db_session,
        other_person,
        BASE_TIME + timedelta(days=5),
        [("person_words", "別の本人")],
    )
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, person.id)

    assert response.status_code == 200
    assert [w["id"] for w in response.json()["past_words"]] == [str(expected[0].id)]


def test_returns_empty_list_when_no_past_words(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, person.id)

    assert response.status_code == 200
    assert response.json() == {"past_words": []}


def test_returns_403_for_other_users_person(client_factory, db_session, masters):
    person = _create_person(db_session)
    _create_record(db_session, person, BASE_TIME, [("person_words", "他人のことば")])
    other_user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(other_user)
    db_session.flush()
    client = client_factory(other_user)

    response = _get(client, person.id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCESS_DENIED"


def test_returns_404_when_person_not_found(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, uuid.uuid4())

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


@pytest.mark.parametrize("theme_id", [999, 32768])
def test_returns_404_when_theme_not_found(
    client_factory, db_session, masters, theme_id
):
    person = _create_person(db_session)
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, person.id, theme_id)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_returns_422_when_theme_id_missing(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = client_factory(db_session.get(User, person.user_id))

    response = client.get(f"/api/v1/persons/{person.id}/past-words")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


@pytest.mark.parametrize("theme_id", ["abc", "1.5", ""])
def test_returns_422_when_theme_id_invalid(
    client_factory, db_session, masters, theme_id
):
    person = _create_person(db_session)
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, person.id, theme_id)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_returns_422_when_person_id_invalid(client_factory, db_session, masters):
    person = _create_person(db_session)
    client = client_factory(db_session.get(User, person.user_id))

    response = _get(client, "not-a-uuid")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_requires_authentication(make_app, db_session, masters):
    person = _create_person(db_session)
    app = make_app()
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app)

    response = _get(client, person.id)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"
