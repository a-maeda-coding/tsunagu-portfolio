import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.core.exceptions import AppError
from app.db.models import PaymentPurchase, Person, User, UserPlanState
from app.services import persons as service


def _create_user_with_persons(db_session, count=1):
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    created = []
    for i in range(count):
        person = Person(
            user_id=user.id,
            display_name=f"テスト{i}",
            relationship="mother",
        )
        db_session.add(person)
        created.append(person)
    db_session.flush()
    state = UserPlanState(user_id=user.id, selection_epoch=0)
    if created:
        state.free_person_id = created[0].id
        state.free_selection_epoch = 0
    db_session.add(state)
    db_session.flush()
    return user, created


def _create_user_with_plan_state(db_session):
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    db_session.add(UserPlanState(user_id=user.id, selection_epoch=0))
    db_session.flush()
    return user


def test_list_persons_returns_own_persons(db_session):
    user, persons = _create_user_with_persons(db_session, count=2)

    result = service.list_persons(db_session, user.id)

    assert {p.id for p in result} == {p.id for p in persons}


def test_list_persons_returns_empty_when_none(db_session):
    user, _ = _create_user_with_persons(db_session, count=0)

    result = service.list_persons(db_session, user.id)

    assert result == []


def test_list_persons_excludes_other_users(db_session):
    _, persons = _create_user_with_persons(db_session, count=1)
    other_user, _ = _create_user_with_persons(db_session, count=1)

    result = service.list_persons(db_session, other_user.id)

    assert persons[0].id not in {p.id for p in result}


def test_get_person_returns_own_person(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    result = service.get_person(db_session, persons[0].id, user.id)

    assert result.id == persons[0].id


def test_get_person_other_user_raises_403(db_session):
    _, persons = _create_user_with_persons(db_session, count=1)
    other_user, _ = _create_user_with_persons(db_session, count=0)

    with pytest.raises(AppError) as exc_info:
        service.get_person(db_session, persons[0].id, other_user.id)

    assert exc_info.value.status_code == 403


def test_get_person_unknown_raises_404(db_session):
    user, _ = _create_user_with_persons(db_session, count=0)

    with pytest.raises(AppError) as exc_info:
        service.get_person(db_session, uuid.uuid4(), user.id)

    assert exc_info.value.status_code == 404


def test_update_person_updates_display_name(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    result = service.update_person(
        db_session, persons[0].id, user.id, "新しい名前", None
    )

    assert result.display_name == "新しい名前"
    assert result.relationship == "mother"


def test_update_person_updates_relationship(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    result = service.update_person(db_session, persons[0].id, user.id, None, "father")

    assert result.relationship == "father"


def test_update_person_trims_whitespace(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    result = service.update_person(
        db_session, persons[0].id, user.id, "  空白付き  ", None
    )

    assert result.display_name == "空白付き"


def test_update_person_no_fields_raises_422(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    with pytest.raises(AppError) as exc_info:
        service.update_person(db_session, persons[0].id, user.id, None, None)

    assert exc_info.value.status_code == 422


def test_update_person_blank_name_raises_422(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    with pytest.raises(AppError) as exc_info:
        service.update_person(db_session, persons[0].id, user.id, "   ", None)

    assert exc_info.value.status_code == 422


def test_update_person_invalid_relationship_raises_422(db_session):
    user, persons = _create_user_with_persons(db_session, count=1)

    with pytest.raises(AppError) as exc_info:
        service.update_person(db_session, persons[0].id, user.id, None, "friend")

    assert exc_info.value.status_code == 422


def test_update_person_other_user_raises_403(db_session):
    _, persons = _create_user_with_persons(db_session, count=1)
    other_user, _ = _create_user_with_persons(db_session, count=0)

    with pytest.raises(AppError) as exc_info:
        service.update_person(db_session, persons[0].id, other_user.id, "名前", None)

    assert exc_info.value.status_code == 403


def test_create_person_success(db_session):
    user = _create_user_with_plan_state(db_session)

    result = service.create_person(db_session, user.id, "さちこ", "mother")

    assert result.display_name == "さちこ"
    assert result.relationship == "mother"
    assert result.user_id == user.id
    state = db_session.get(UserPlanState, user.id)
    assert state.free_person_id == result.id
    assert state.free_selection_epoch == state.selection_epoch == 0


def test_create_person_trims_whitespace(db_session):
    user = _create_user_with_plan_state(db_session)

    result = service.create_person(db_session, user.id, "  さちこ  ", "mother")

    assert result.display_name == "さちこ"


def test_create_person_blank_name_raises_422(db_session):
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()

    with pytest.raises(AppError) as exc_info:
        service.create_person(db_session, user.id, "   ", "mother")

    assert exc_info.value.status_code == 422


def test_create_person_invalid_relationship_raises_422(db_session):
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()

    with pytest.raises(AppError) as exc_info:
        service.create_person(db_session, user.id, "さちこ", "friend")

    assert exc_info.value.status_code == 422


def test_create_person_at_limit_raises_409(db_session):
    user, _ = _create_user_with_persons(db_session, count=3)

    with pytest.raises(AppError) as exc_info:
        service.create_person(db_session, user.id, "4人目", "mother")

    assert exc_info.value.status_code == 409
    assert exc_info.value.code.value == "PERSON_LIMIT_REACHED"


@pytest.mark.parametrize("existing_count", [1, 2])
def test_create_person_after_family_period_ends_requires_plan(
    db_session, existing_count
):
    user, persons = _create_user_with_persons(db_session, count=existing_count)

    with pytest.raises(AppError) as exc_info:
        service.create_person(db_session, user.id, "追加本人", "other")

    assert exc_info.value.status_code == 403
    assert exc_info.value.code.value == "FAMILY_PLAN_REQUIRED"
    assert len(service.list_persons(db_session, user.id)) == len(persons)


def test_create_person_after_explicit_family_expiry_requires_plan(db_session):
    user, persons = _create_user_with_persons(db_session, count=2)
    state = db_session.get(UserPlanState, user.id)
    now = datetime.now(UTC)
    purchase = PaymentPurchase(
        user_id=user.id,
        status="fulfilled",
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        payment_success_event_id=f"event-{uuid.uuid4()}",
        paid_at=now - timedelta(days=366),
        valid_until=now - timedelta(days=1),
        fulfilled_at=now - timedelta(days=366),
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
    )
    db_session.add(purchase)
    db_session.flush()
    state.latest_purchase_id = purchase.id
    state.selection_epoch = 1
    state.free_person_id = None
    state.free_selection_epoch = None
    db_session.flush()

    with pytest.raises(AppError) as exc_info:
        service.create_person(db_session, user.id, "追加本人", "other")

    assert exc_info.value.status_code == 403
    assert exc_info.value.code.value == "FAMILY_PLAN_REQUIRED"
    assert len(service.list_persons(db_session, user.id)) == len(persons)


def test_create_person_after_family_period_ends_with_three_keeps_limit_error(
    db_session,
):
    user, persons = _create_user_with_persons(db_session, count=3)

    with pytest.raises(AppError) as exc_info:
        service.create_person(db_session, user.id, "4人目", "other")

    assert exc_info.value.status_code == 409
    assert exc_info.value.code.value == "PERSON_LIMIT_REACHED"
    assert len(service.list_persons(db_session, user.id)) == len(persons)


def test_create_person_during_active_family_period_allows_up_to_three(db_session):
    user, _ = _create_user_with_persons(db_session, count=2)
    state = db_session.get(UserPlanState, user.id)
    now = datetime.now(UTC)
    purchase = PaymentPurchase(
        user_id=user.id,
        status="fulfilled",
        amount=500,
        currency="jpy",
        stripe_price_id="price_test_500",
        stripe_idempotency_key=f"purchase-{uuid.uuid4()}",
        payment_success_event_id=f"event-{uuid.uuid4()}",
        paid_at=now - timedelta(days=1),
        valid_until=now + timedelta(days=364),
        fulfilled_at=now - timedelta(days=1),
        checkout_request_params={"mode": "payment"},
        stripe_api_version="2026-08-26.dahlia",
    )
    db_session.add(purchase)
    db_session.flush()
    state.latest_purchase_id = purchase.id
    db_session.flush()

    result = service.create_person(db_session, user.id, "3人目", "other")

    assert result.user_id == user.id
    assert len(service.list_persons(db_session, user.id)) == 3
