"""会話記録の取消(invalidate_record)の同時実行テスト。

db_sessionは全テスト共通の未commit取引のため、別接続からは対象行が見えず、
実際の競合を再現できない。このテストだけは専用にSessionLocal()でcommitして
データを用意し、2つの独立した接続を使って行ロックを衝突させる。
他のテストと衝突しないよう専用のIDを使い、データは必ず後始末する。
"""

import threading
import uuid
from datetime import UTC, datetime

from sqlalchemy import delete

from app.db.models import (
    AcpItem,
    AcpTheme,
    ConversationRecord,
    Person,
    User,
)
from app.db.session import SessionLocal
from app.services import conversation_records as service

THEME_ID = 9941
ITEM_ID = 9941


def test_concurrent_invalidate_keeps_first_invalidated_at():
    """同時に取消しても、最初のinvalidated_atが書き換えられないことを確認する。

    流れ:
    1. スレッドAがinvalidate_recordで取消日時を設定し、あえてcommitせず
       行ロックを保持し続ける。
    2. スレッドBが同じ記録でinvalidate_recordを呼び、Aのロックが解放される
       までブロックされることを確認する(ここで実際の競合を再現できる)。
       Bは所有者確認のため、ロックなしで「未取消」の状態を先に読み込んでいる。
    3. Aがcommitすると、Bはロック取得後に最新状態を読み直し、取消済みと
       判断してAの日時をそのまま返す。

    行ロックを外すと、手順2の「Bが待たされている」確認で失敗する。
    """
    setup_session = SessionLocal()
    try:
        user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
        setup_session.add(user)
        setup_session.flush()
        person = Person(
            user_id=user.id, display_name="テスト太郎", relationship="mother"
        )
        setup_session.add(person)
        setup_session.add(
            AcpTheme(
                id=THEME_ID,
                code="lock_test_theme_records",
                name="ロック検証用テーマ",
                sort_order=THEME_ID,
            )
        )
        setup_session.flush()
        setup_session.add(
            AcpItem(
                id=ITEM_ID,
                theme_id=THEME_ID,
                code="lock_test_item_records",
                name="ロック検証用項目",
                item_type="subtopic",
                sort_order=1,
            )
        )
        setup_session.flush()
        record = ConversationRecord(
            source_session_id=uuid.uuid4(),
            person_id=person.id,
            selected_item_id=ITEM_ID,
            conversation_note="架空の振り返り",
            opening_phrase="架空の話しかけ方",
            follow_up_phrases=[],
        )
        setup_session.add(record)
        setup_session.flush()
        setup_session.commit()
        record_id = record.id
        user_id = user.id
        person_id = person.id
    finally:
        setup_session.close()

    session_a = SessionLocal()
    session_b = SessionLocal()
    lock_acquired = threading.Event()
    release_lock = threading.Event()
    result: dict = {}

    def hold_lock_then_commit():
        result["a"] = service.invalidate_record(session_a, record_id, user_id)
        result["a_invalidated_at"] = result["a"].invalidated_at
        lock_acquired.set()
        release_lock.wait(timeout=5)
        session_a.commit()

    def invalidate_concurrently():
        result["b"] = service.invalidate_record(session_b, record_id, user_id)
        result["b_invalidated_at"] = result["b"].invalidated_at
        session_b.commit()

    thread_a = threading.Thread(target=hold_lock_then_commit)
    thread_b = threading.Thread(target=invalidate_concurrently)

    # スレッドの起動・解放は、途中のassertが失敗しても必ず行う
    # (Bを起動したままreturnすると、ロック待ちで残り続けてしまうため)。
    try:
        thread_a.start()
        assert lock_acquired.wait(timeout=5), "スレッドAが行ロックを取得できなかった"

        thread_b.start()
        thread_b.join(timeout=1)
        assert thread_b.is_alive(), (
            "Bが行ロック待ちでブロックされていない(競合を再現できていない)"
        )
    finally:
        release_lock.set()
        if thread_a.ident is not None:
            thread_a.join(timeout=5)
        if thread_b.ident is not None:
            thread_b.join(timeout=5)

    # commitしたテストデータは、途中のassertが失敗しても必ず削除する
    try:
        assert not thread_a.is_alive(), "スレッドAが時間内に終了しなかった"
        assert not thread_b.is_alive(), "スレッドBが時間内に終了しなかった"
        assert "b" in result, "スレッドBが取消処理を完了できなかった"

        assert result["a_invalidated_at"] is not None
        # Bは最初の取消日時をそのまま返し、書き換えない
        assert result["b_invalidated_at"] == result["a_invalidated_at"]

        confirm_session = SessionLocal()
        try:
            saved = confirm_session.get(ConversationRecord, record_id)
            assert saved.invalidated_at == result["a_invalidated_at"]
            assert saved.invalidated_at <= datetime.now(UTC)
        finally:
            confirm_session.close()
    finally:
        session_a.close()
        session_b.close()
        cleanup_session = SessionLocal()
        try:
            cleanup_session.execute(
                delete(ConversationRecord).where(ConversationRecord.id == record_id)
            )
            cleanup_session.execute(delete(Person).where(Person.id == person_id))
            cleanup_session.execute(delete(User).where(User.id == user_id))
            cleanup_session.execute(delete(AcpItem).where(AcpItem.id == ITEM_ID))
            cleanup_session.execute(delete(AcpTheme).where(AcpTheme.id == THEME_ID))
            cleanup_session.commit()
        finally:
            cleanup_session.close()
