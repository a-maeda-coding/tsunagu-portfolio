"""正式保存(complete_session)の、同時実行・競合・保存失敗のテスト。

db_sessionは全テスト共通の未commit取引のため、別接続からは対象行が見えず、
実際の競合や、commitされなかったことの確認ができない。そのため、このファイルの
うち「同時保存」と「保存失敗」のテストは、専用のSessionLocal()でcommitして
データを用意し、専用のIDを使って、後始末も必ず行う。
UNIQUE競合のテストだけは、db_sessionの中で完結させる。
"""

import logging
import threading
import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.exceptions import AppError
from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    Person,
    User,
)
from app.db.session import SessionLocal
from app.services import conversation_completion as service
from app.services import conversation_sessions as sessions_service

THEME_ID = 9951
ITEM_ID = 9951


_COMPLETE_LOGGER = "app.api.conversation_completion"


@pytest.fixture(autouse=True)
def allow_recording_for_existing_completion_tests(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """既存の正式保存・競合テストでは、#88の利用資格判定を分離する。"""
    monkeypatch.setattr(
        "app.services.conversation_completion.require_recording_access",
        lambda *_args, **_kwargs: None,
    )
    monkeypatch.setattr(
        "app.services.conversation_sessions.require_recording_access",
        lambda *_args, **_kwargs: None,
    )


def _complete_log_entries(caplog: pytest.LogCaptureFixture) -> list[tuple[int, str]]:
    """正式保存のApplication Log(level, message)だけを取り出す(ログ設計4.1)。"""
    return [
        (record.levelno, record.getMessage())
        for record in caplog.records
        if record.name == _COMPLETE_LOGGER
    ]


def _candidate(text: str) -> dict:
    return {
        "draft_id": str(uuid.uuid4()),
        "text": text,
        "category": "person_words",
        "include_in_record": True,
    }


def _commit_test_data() -> dict:
    """commitしたテストデータを作り、後始末に必要なIDを返す。"""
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
                code="complete_test_theme",
                name="正式保存検証用テーマ",
                sort_order=THEME_ID,
            )
        )
        setup_session.flush()
        setup_session.add(
            AcpItem(
                id=ITEM_ID,
                theme_id=THEME_ID,
                code="complete_test_item",
                name="正式保存検証用項目",
                item_type="subtopic",
                sort_order=1,
            )
        )
        setup_session.flush()
        conversation_session = ConversationSession(
            person_id=person.id,
            selected_item_id=ITEM_ID,
            opening_phrase="話しかけ方",
            conversation_note="架空の振り返り",
            draft_candidates=[_candidate("ことばA"), _candidate("ことばB")],
            current_stage="confirmation",
        )
        setup_session.add(conversation_session)
        setup_session.flush()
        setup_session.commit()
        return {
            "user_id": user.id,
            "person_id": person.id,
            "session_id": conversation_session.id,
        }
    finally:
        setup_session.close()


def _cleanup_test_data(ids: dict) -> None:
    cleanup_session = SessionLocal()
    try:
        record_ids = select(ConversationRecord.id).where(
            ConversationRecord.person_id == ids["person_id"]
        )
        cleanup_session.execute(
            delete(AcpRecord).where(AcpRecord.conversation_record_id.in_(record_ids))
        )
        cleanup_session.execute(
            delete(ConversationRecord).where(
                ConversationRecord.person_id == ids["person_id"]
            )
        )
        cleanup_session.execute(
            delete(ConversationSession).where(
                ConversationSession.person_id == ids["person_id"]
            )
        )
        cleanup_session.execute(delete(Person).where(Person.id == ids["person_id"]))
        cleanup_session.execute(delete(User).where(User.id == ids["user_id"]))
        cleanup_session.execute(delete(AcpItem).where(AcpItem.id == ITEM_ID))
        cleanup_session.execute(delete(AcpTheme).where(AcpTheme.id == THEME_ID))
        cleanup_session.commit()
    finally:
        cleanup_session.close()


def test_concurrent_complete_creates_only_one_record():
    """同じ途中会話を同時に正式保存しても、記録が1件しか作られないことを確認する。

    流れ:
    1. スレッドAがcomplete_sessionで記録を作り、あえてcommitせず、途中会話の
       行ロックを保持し続ける。
    2. スレッドBが同じ途中会話でcomplete_sessionを呼び、Aのロックが解放される
       までブロックされることを確認する(ここで実際の競合を再現できる)。
       Bは、Aの保存前に「まだ記録がない」と判断している。
    3. Aがcommitすると、Bはロック取得を試みるが、途中会話はすでに削除されている。
       Bは404ではなく、Aが作った記録を「保存済み」として返す(新規作成なし)。
    """
    ids = _commit_test_data()
    session_a = SessionLocal()
    session_b = SessionLocal()
    lock_acquired = threading.Event()
    release_lock = threading.Event()
    result: dict = {}

    def hold_lock_then_commit():
        result["a"] = service.complete_session(
            session_a, ids["session_id"], ids["user_id"]
        )
        result["a_record_id"] = result["a"].record.id
        lock_acquired.set()
        release_lock.wait(timeout=5)
        session_a.commit()

    def complete_concurrently():
        try:
            result["b"] = service.complete_session(
                session_b, ids["session_id"], ids["user_id"]
            )
            result["b_record_id"] = result["b"].record.id
            session_b.commit()
        except AppError as error:
            result["b_error"] = error

    thread_a = threading.Thread(target=hold_lock_then_commit)
    thread_b = threading.Thread(target=complete_concurrently)

    # スレッドの起動・解放は、途中のassertが失敗しても必ず行う
    # (Bを起動したままreturnすると、ロック待ちで残り続けてしまうため)。
    try:
        try:
            thread_a.start()
            assert lock_acquired.wait(timeout=5), (
                "スレッドAが行ロックを取得できなかった"
            )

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

        assert not thread_a.is_alive(), "スレッドAが時間内に終了しなかった"
        assert not thread_b.is_alive(), "スレッドBが時間内に終了しなかった"
        assert "b_error" not in result, f"Bがエラーになった: {result.get('b_error')}"

        assert result["a"].created is True
        # Bは新しい記録を作らず、Aの記録を返す
        assert result["b"].created is False
        assert result["b_record_id"] == result["a_record_id"]

        confirm_session = SessionLocal()
        try:
            records = confirm_session.scalars(
                select(ConversationRecord).where(
                    ConversationRecord.person_id == ids["person_id"]
                )
            ).all()
            assert len(records) == 1
            acp_records = confirm_session.scalars(
                select(AcpRecord).where(
                    AcpRecord.conversation_record_id == records[0].id
                )
            ).all()
            assert len(acp_records) == 2
            assert confirm_session.get(ConversationSession, ids["session_id"]) is None
        finally:
            confirm_session.close()
    finally:
        session_a.close()
        session_b.close()
        _cleanup_test_data(ids)


def test_unique_conflict_on_insert_returns_existing_record(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
):
    """INSERT時にsource_session_idのUNIQUE競合が起きても、500にせず既存の記録を返す。

    競合は、2つのRequestが同時に「まだ記録がない」と判断した場合に起きる。
    ここでは、最初の存在確認だけ「なし」を返すよう差し替えて、その状況を再現する。
    競合後も、同じSessionを引き続き使えること(transaction全体が壊れないこと)も確認する。
    """
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()
    person = Person(user_id=user.id, display_name="テスト花子", relationship="mother")
    db_session.add(person)
    db_session.add(
        AcpTheme(
            id=THEME_ID, code="complete_test_theme_u", name="T", sort_order=THEME_ID
        )
    )
    db_session.flush()
    db_session.add(
        AcpItem(
            id=ITEM_ID,
            theme_id=THEME_ID,
            code="complete_test_item_u",
            name="I",
            item_type="subtopic",
            sort_order=1,
        )
    )
    db_session.flush()
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=ITEM_ID,
        opening_phrase="話しかけ方",
        conversation_note="架空の振り返り",
        draft_candidates=[_candidate("ことば")],
        current_stage="confirmation",
    )
    db_session.add(conversation_session)
    db_session.flush()
    # 別のRequestが先に作った記録(同じsource_session_id)
    existing = ConversationRecord(
        source_session_id=conversation_session.id,
        person_id=person.id,
        selected_item_id=ITEM_ID,
        conversation_note="先に保存された記録",
        opening_phrase="話しかけ方",
        follow_up_phrases=[],
    )
    db_session.add(existing)
    db_session.flush()

    original_find: Callable = service._find_record_by_source
    calls = {"count": 0}

    def find_none_first(session: Session, session_id: uuid.UUID):
        calls["count"] += 1
        if calls["count"] == 1:
            return None
        return original_find(session, session_id)

    monkeypatch.setattr(service, "_find_record_by_source", find_none_first)

    result = service.complete_session(db_session, conversation_session.id, user.id)

    assert result.created is False
    assert result.record.id == existing.id
    # 重複した記録は作られず、競合後もSessionを使い続けられる
    count = db_session.scalars(
        select(ConversationRecord).where(ConversationRecord.person_id == person.id)
    ).all()
    assert len(count) == 1


def test_session_deleted_between_existence_check_and_owner_check_returns_existing(
    monkeypatch: pytest.MonkeyPatch,
):
    """最初の存在確認の後・所有者確認の前に、別のRequestが保存を完了(commit)しても、
    保存済みの記録を返すことを確認する。

    (aitutor-review・PR #112へのレビュー指摘。API設計10.7節「sessionが既に
    存在しない場合は404。ただし同じsource_session_idの正式記録が存在する場合は
    冪等性を優先」)

    db_sessionは全テスト共通の未commit取引のため、別Requestのcommit後の見え方を
    再現できない。このテストだけは、独立した2つのSessionLocal()(session_aが
    Request A、session_bがRequest B)を使い、実際にcommitして確認する。

    流れ:
    1. Request Bが最初の存在確認を行う。まだ記録がないため「なし」となる。
    2. その直後に、Request Aが同じ途中会話の正式保存を完了し、commitする
       (記録が作られ、途中会話が削除される)。
    3. Request Bは続けて所有者確認を行うが、途中会話はすでに存在しない。
       404ではなく、Request Aが作った記録を「保存済み」として返す。
    4. 記録は1件のまま、途中会話は0件で、ACP記録も二重に作られていない。
    """
    ids = _commit_test_data()
    session_a = SessionLocal()
    session_b = SessionLocal()
    result_a: dict = {}
    original_find: Callable = service._find_record_by_source
    calls = {"count": 0}

    def find_then_other_request_completes(session: Session, target_id: uuid.UUID):
        calls["count"] += 1
        found = original_find(session, target_id)
        if calls["count"] == 1:
            # Request Bの最初の存在確認の直後に、Request Aが正式保存を完了する
            saved = service.complete_session(
                session_a, ids["session_id"], ids["user_id"]
            )
            result_a["record_id"] = saved.record.id
            session_a.commit()
        return found

    monkeypatch.setattr(
        service, "_find_record_by_source", find_then_other_request_completes
    )

    try:
        result_b = service.complete_session(
            session_b, ids["session_id"], ids["user_id"]
        )
        session_b.commit()

        assert calls["count"] >= 3, "競合(Aの完了後の再確認)が再現できていない"
        assert result_b.created is False
        assert result_b.record.id == result_a["record_id"]

        confirm_session = SessionLocal()
        try:
            records = confirm_session.scalars(
                select(ConversationRecord).where(
                    ConversationRecord.person_id == ids["person_id"]
                )
            ).all()
            assert [r.id for r in records] == [result_a["record_id"]]
            acp_records = confirm_session.scalars(
                select(AcpRecord).where(
                    AcpRecord.conversation_record_id == records[0].id
                )
            ).all()
            assert len(acp_records) == 2
            assert confirm_session.get(ConversationSession, ids["session_id"]) is None
        finally:
            confirm_session.close()
    finally:
        session_a.close()
        session_b.close()
        _cleanup_test_data(ids)


def test_failed_save_keeps_session_and_creates_nothing(
    make_app: Callable,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
):
    """保存の途中で失敗したら、500を返し、記録は何も残らず、途中会話は保持される。

    記録の作成後、ACP記録の作成で失敗させる。このとき、すでに作成済みの
    正式記録もrollbackされ、途中会話が消えていないことを、別Sessionから確認する。
    rollbackしたことは、安全な例外種別だけでログに記録される(ログ設計4.1・8章)。
    """
    caplog.set_level(logging.INFO, logger="app")
    ids = _commit_test_data()
    try:

        def fail_to_build(*args, **kwargs):
            raise RuntimeError("テスト用の保存失敗")

        monkeypatch.setattr(service, "_build_acp_records", fail_to_build)

        app = make_app()
        # get_dbは差し替えず、実際にcommit/rollbackされるSessionを使う
        app.dependency_overrides[get_current_user] = lambda: _get_user(ids["user_id"])
        client = TestClient(app, raise_server_exceptions=False)

        response = client.post(
            f"/api/v1/conversation-sessions/{ids['session_id']}/complete"
        )

        assert response.status_code == 500
        assert response.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
        # rollbackしたことを、結果と例外種別だけで記録する(本文・IDは出さない)
        assert _complete_log_entries(caplog) == [
            (
                logging.ERROR,
                "conversation complete failed result=rollback error_type=RuntimeError",
            )
        ]
        for secret in ("ことばA", "ことばB", "架空の振り返り", str(ids["session_id"])):
            assert secret not in caplog.text

        confirm_session = SessionLocal()
        try:
            assert (
                confirm_session.get(ConversationSession, ids["session_id"]) is not None
            )
            records = confirm_session.scalars(
                select(ConversationRecord).where(
                    ConversationRecord.person_id == ids["person_id"]
                )
            ).all()
            assert records == []
        finally:
            confirm_session.close()
    finally:
        _cleanup_test_data(ids)


def test_commit_failure_returns_error_and_keeps_session(
    make_app: Callable, caplog: pytest.LogCaptureFixture
):
    """commit(DB確定)に失敗したら、201ではなくエラー応答になり、何も保存されず、
    途中会話が(別Sessionから見ても)残ることを確認する。

    (#59のレビュー指摘と同じ観点。テスト設計 SC-61-009「DB確定を失敗させる」)

    アプリが使うSessionを、実際にcommit/rollbackできる専用のSessionLocal()に
    差し替え、commitだけを失敗させる。DB確定の失敗も、rollbackとして記録される。
    """
    caplog.set_level(logging.INFO, logger="app")
    ids = _commit_test_data()
    try:
        app_session = SessionLocal()
        try:
            app_user = app_session.get(User, ids["user_id"])
            app = make_app()
            app.dependency_overrides[get_db] = lambda: app_session
            app.dependency_overrides[get_current_user] = lambda: app_user
            client = TestClient(app)

            def failing_commit():
                raise RuntimeError("simulated commit failure")

            app_session.commit = failing_commit

            response = client.post(
                f"/api/v1/conversation-sessions/{ids['session_id']}/complete"
            )

            # 成功(201)として返してはいけない
            assert response.status_code == 500
            assert _complete_log_entries(caplog) == [
                (
                    logging.ERROR,
                    "conversation complete failed "
                    "result=rollback error_type=RuntimeError",
                )
            ]
            for secret in (
                "ことばA",
                "ことばB",
                "架空の振り返り",
                str(ids["session_id"]),
            ):
                assert secret not in caplog.text
        finally:
            app_session.rollback()
            app_session.close()

        verify_session = SessionLocal()
        try:
            assert (
                verify_session.get(ConversationSession, ids["session_id"]) is not None
            )
            records = verify_session.scalars(
                select(ConversationRecord).where(
                    ConversationRecord.person_id == ids["person_id"]
                )
            ).all()
            assert records == []
        finally:
            verify_session.close()
    finally:
        _cleanup_test_data(ids)


def test_complete_returns_404_when_session_is_discarded_while_waiting():
    """正式保存の待機中に、途中会話が破棄された場合は、404になることを確認する。

    (API設計10.7節「sessionが既に存在しない場合は404 Not Found」)

    流れ:
    1. スレッドAが途中会話を破棄し、あえてcommitせず、行ロックを保持し続ける。
    2. スレッドBが正式保存を呼び、Aのロックが解放されるまでブロックされることを
       確認する。
    3. Aがcommitすると、Bはロック取得時に途中会話がすでに存在しない。同じ
       source_session_idの正式記録もないため、500ではなく404になり、記録も作られない。
    """
    ids = _commit_test_data()
    session_a = SessionLocal()
    session_b = SessionLocal()
    lock_acquired = threading.Event()
    release_lock = threading.Event()
    result: dict = {}

    def discard_and_hold_lock():
        sessions_service.discard_session(session_a, ids["session_id"], ids["user_id"])
        lock_acquired.set()
        release_lock.wait(timeout=5)
        session_a.commit()

    def complete_concurrently():
        try:
            service.complete_session(session_b, ids["session_id"], ids["user_id"])
        except AppError as error:
            result["b_error"] = error

    thread_a = threading.Thread(target=discard_and_hold_lock)
    thread_b = threading.Thread(target=complete_concurrently)

    try:
        try:
            thread_a.start()
            assert lock_acquired.wait(timeout=5), (
                "スレッドAが行ロックを取得できなかった"
            )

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

        assert not thread_a.is_alive(), "スレッドAが時間内に終了しなかった"
        assert not thread_b.is_alive(), "スレッドBが時間内に終了しなかった"
        assert "b_error" in result, "正式保存が競合後もエラーにならなかった"
        assert result["b_error"].status_code == 404
        assert result["b_error"].code.value == "NOT_FOUND"

        session_b.rollback()
        confirm_session = SessionLocal()
        try:
            records = confirm_session.scalars(
                select(ConversationRecord).where(
                    ConversationRecord.person_id == ids["person_id"]
                )
            ).all()
            assert records == []
        finally:
            confirm_session.close()
    finally:
        session_a.close()
        session_b.close()
        _cleanup_test_data(ids)


def _get_user(user_id: uuid.UUID) -> User:
    with SessionLocal() as session:
        user = session.get(User, user_id)
        session.expunge(user)
        return user
