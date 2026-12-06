from sqlalchemy import func, select

from app.db.models import AcpItem, AcpTheme, Person, User
from scripts import seed


def _item_ids(session):
    rows = session.execute(select(AcpItem.code, AcpItem.id).order_by(AcpItem.id))
    return {code: item_id for code, item_id in rows}


def test_seed_master_creates_6_themes_and_22_items(db_session):
    seed.seed_master(db_session)

    assert db_session.scalar(select(func.count()).select_from(AcpTheme)) == 6
    assert db_session.scalar(select(func.count()).select_from(AcpItem)) == 22
    item_types = dict(
        db_session.execute(
            select(AcpItem.item_type, func.count()).group_by(AcpItem.item_type)
        ).all()
    )
    assert item_types == {"subtopic": 15, "step": 7}


def test_seed_master_matches_design_doc(db_session):
    seed.seed_master(db_session)

    theme_1 = db_session.get(AcpTheme, 1)
    assert theme_1.code == "theme_1"
    assert theme_1.name == "大切にしていること・自分らしさ"

    item = db_session.scalar(select(AcpItem).where(AcpItem.code == "theme_5_step_1"))
    assert item.theme_id == 5
    assert item.item_type == "step"
    assert item.sort_order == 1


def test_seed_master_is_idempotent_and_keeps_ids(db_session):
    seed.seed_master(db_session)
    first = _item_ids(db_session)

    seed.seed_master(db_session)

    assert db_session.scalar(select(func.count()).select_from(AcpTheme)) == 6
    assert db_session.scalar(select(func.count()).select_from(AcpItem)) == 22
    assert _item_ids(db_session) == first


def test_seed_master_restores_changed_name(db_session):
    seed.seed_master(db_session)
    item = db_session.scalar(select(AcpItem).where(AcpItem.code == "theme_1_item_1"))
    item.name = "書き換えた名前"
    db_session.flush()

    seed.seed_master(db_session)
    db_session.refresh(item)

    assert item.name == "大切にしている時間や過ごし方"


def test_seed_demo_is_idempotent(db_session):
    seed.seed_demo(db_session)
    seed.seed_demo(db_session)

    users = db_session.scalars(
        select(User).where(User.firebase_uid == seed.DEMO_FIREBASE_UID)
    ).all()
    assert len(users) == 1
    persons = db_session.scalars(
        select(Person).where(Person.user_id == users[0].id)
    ).all()
    assert len(persons) == 1
    assert persons[0].display_name == seed.DEMO_PERSON_NAME


def test_reset_demo_removes_demo_data_but_keeps_master(db_session):
    seed.seed_master(db_session)
    seed.seed_demo(db_session)

    seed.reset_demo(db_session)

    assert (
        db_session.scalar(
            select(User).where(User.firebase_uid == seed.DEMO_FIREBASE_UID)
        )
        is None
    )
    assert db_session.scalar(select(func.count()).select_from(AcpItem)) == 22


def test_reset_demo_command_refused_outside_development(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")

    assert seed.main(["seed", "reset-demo"]) == 1


def test_seed_demo_command_refused_outside_development(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")

    assert seed.main(["seed", "demo"]) == 1


def test_seed_all_command_refused_outside_development(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")

    assert seed.main(["seed", "all"]) == 1
