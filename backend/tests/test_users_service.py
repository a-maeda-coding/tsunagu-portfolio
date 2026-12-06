import threading
import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db.models import User, UserPlanState
from app.db.session import SessionLocal
from app.services.users import get_user_by_firebase_uid, sync_user


def test_sync_user_creates_once(db_session: Session) -> None:
    user, created = sync_user(db_session, "test-firebase-uid-sync-001")
    again, created_again = sync_user(db_session, "test-firebase-uid-sync-001")

    assert created is True
    assert created_again is False
    assert again.id == user.id
    state = db_session.get(UserPlanState, user.id)
    assert state is not None
    assert state.selection_epoch == 0


def test_get_user_by_firebase_uid_returns_none_when_missing(
    db_session: Session,
) -> None:
    assert get_user_by_firebase_uid(db_session, "test-firebase-uid-missing") is None


def test_concurrent_sync_creates_only_one_user() -> None:
    """同じfirebase_uidで同時に同期しても、ユーザーは1件だけ作成される。

    別々の接続で実際にcommitする必要があるため、db_sessionのロールバックは使わず、
    テスト用のfirebase_uidで作成した行を最後に削除する。
    """
    firebase_uid = f"test-firebase-uid-concurrent-{uuid.uuid4()}"
    workers = 5
    barrier = threading.Barrier(workers)
    results: list[tuple[uuid.UUID, bool]] = []
    errors: list[BaseException] = []
    lock = threading.Lock()

    def run() -> None:
        try:
            with SessionLocal() as session:
                barrier.wait(timeout=10)
                user, created = sync_user(session, firebase_uid)
                with lock:
                    results.append((user.id, created))
        except BaseException as exc:  # noqa: BLE001 - スレッド内の失敗をテストへ伝える
            with lock:
                errors.append(exc)

    threads = [threading.Thread(target=run) for _ in range(workers)]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        assert errors == []
        assert len(results) == workers
        assert len({user_id for user_id, _ in results}) == 1
        assert sum(created for _, created in results) == 1
        with SessionLocal() as session:
            count = session.scalar(
                select(func.count())
                .select_from(User)
                .where(User.firebase_uid == firebase_uid)
            )
        assert count == 1
    finally:
        with SessionLocal() as session:
            user_ids = select(User.id).where(User.firebase_uid == firebase_uid)
            session.execute(
                delete(UserPlanState).where(UserPlanState.user_id.in_(user_ids))
            )
            session.execute(delete(User).where(User.firebase_uid == firebase_uid))
            session.commit()
