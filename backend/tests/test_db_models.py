import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    Person,
    User,
)


def test_create_user_success(db_session):
    user = User(firebase_uid="test-firebase-uid-001")
    db_session.add(user)
    db_session.flush()

    assert user.id is not None
    assert user.created_at is not None


def test_person_invalid_relationship_raises(db_session):
    user = User(firebase_uid="test-firebase-uid-002")
    db_session.add(user)
    db_session.flush()

    person = Person(
        user_id=user.id,
        display_name="テスト太郎",
        relationship="invalid_value",
    )
    db_session.add(person)

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_person_requires_existing_user_fk(db_session):
    person = Person(
        user_id=uuid.uuid4(),
        display_name="テスト太郎",
        relationship="mother",
    )
    db_session.add(person)

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_acp_item_duplicate_sort_order_in_theme_raises(db_session):
    theme = AcpTheme(id=901, code="test_theme", name="テストテーマ", sort_order=901)
    db_session.add(theme)
    db_session.flush()

    item1 = AcpItem(
        id=901,
        theme_id=901,
        code="test_item_1",
        name="テスト項目1",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item1)
    db_session.flush()

    item2 = AcpItem(
        id=902,
        theme_id=901,
        code="test_item_2",
        name="テスト項目2",
        item_type="subtopic",
        sort_order=1,
    )
    db_session.add(item2)

    with pytest.raises(IntegrityError):
        db_session.flush()


def _create_person(db_session):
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


def _create_item(db_session):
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


def _create_record(db_session, person, item, source_session_id=None):
    record = ConversationRecord(
        source_session_id=source_session_id or uuid.uuid4(),
        person_id=person.id,
        selected_item_id=item.id,
        conversation_note="振り返りメモ",
        opening_phrase="話しかけ方",
        follow_up_phrases=[],
    )
    db_session.add(record)
    db_session.flush()
    return record


def _build_session(person, item, current_stage="proposal"):
    return ConversationSession(
        person_id=person.id,
        selected_item_id=item.id,
        opening_phrase="話しかけ方",
        current_stage=current_stage,
    )


def test_conversation_record_duplicate_source_session_id_raises(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    source_session_id = uuid.uuid4()
    _create_record(db_session, person, item, source_session_id)

    with pytest.raises(IntegrityError):
        _create_record(db_session, person, item, source_session_id)


def test_conversation_session_duplicate_person_id_raises(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    db_session.add(_build_session(person, item))
    db_session.flush()

    db_session.add(_build_session(person, item))
    with pytest.raises(IntegrityError):
        db_session.flush()


def test_conversation_session_invalid_current_stage_raises(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    db_session.add(_build_session(person, item, current_stage="invalid_stage"))

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_acp_record_uncertain_category_raises(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    record = _create_record(db_session, person, item)
    db_session.add(
        AcpRecord(
            conversation_record_id=record.id,
            category="uncertain",
            text="AIでは判断できない候補",
            sort_order=1,
        )
    )

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_acp_record_sort_order_zero_raises(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    record = _create_record(db_session, person, item)
    db_session.add(
        AcpRecord(
            conversation_record_id=record.id,
            category="person_words",
            text="大切なことば",
            sort_order=0,
        )
    )

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_acp_record_duplicate_sort_order_raises(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    record = _create_record(db_session, person, item)
    db_session.add(
        AcpRecord(
            conversation_record_id=record.id,
            category="person_words",
            text="大切なことば1",
            sort_order=1,
        )
    )
    db_session.flush()

    db_session.add(
        AcpRecord(
            conversation_record_id=record.id,
            category="family_insight",
            text="家族の気づき",
            sort_order=1,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()


def test_delete_referenced_user_is_restricted(db_session):
    person = _create_person(db_session)
    user = db_session.get(User, person.user_id)
    db_session.delete(user)

    with pytest.raises(IntegrityError):
        db_session.flush()
