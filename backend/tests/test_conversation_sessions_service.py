import threading
import uuid

import pytest
from sqlalchemy import delete, event

from app.core.exceptions import AppError
from app.db.models import AcpItem, AcpTheme, ConversationSession, Person, User
from app.db.session import SessionLocal, engine
from app.services import conversation_sessions as service
from app.services.authorization import get_owned_conversation_session


@pytest.fixture(autouse=True)
def allow_recording_for_existing_session_service_tests(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """既存の途中会話・競合テストでは、#88の利用資格判定を分離する。"""
    monkeypatch.setattr(
        "app.services.conversation_sessions.require_recording_access",
        lambda *_args, **_kwargs: None,
    )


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


def _create_session(db_session, person, item, current_stage="proposal", **kwargs):
    conversation_session = ConversationSession(
        person_id=person.id,
        selected_item_id=item.id,
        opening_phrase="話しかけ方",
        current_stage=current_stage,
        **kwargs,
    )
    db_session.add(conversation_session)
    db_session.flush()
    return conversation_session


# --- get_session ---


def test_get_session_returns_none_when_not_exists(db_session):
    person = _create_person(db_session)

    result = service.get_session(db_session, person.id, person.user_id)

    assert result is None


def test_get_session_returns_existing_session(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    created = _create_session(db_session, person, item)

    result = service.get_session(db_session, person.id, person.user_id)

    assert result.id == created.id


def test_get_session_other_user_person_raises_403(db_session):
    person = _create_person(db_session)
    other_user_id = uuid.uuid4()

    with pytest.raises(AppError) as exc_info:
        service.get_session(db_session, person.id, other_user_id)

    assert exc_info.value.status_code == 403


def test_get_session_unknown_person_raises_404(db_session):
    user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
    db_session.add(user)
    db_session.flush()

    with pytest.raises(AppError) as exc_info:
        service.get_session(db_session, uuid.uuid4(), user.id)

    assert exc_info.value.status_code == 404


# --- update_stage ---


def test_update_stage_allows_proposal_to_reflection(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    result = service.update_stage(
        db_session, conversation_session.id, person.user_id, "reflection"
    )

    assert result.current_stage == "reflection"


def test_update_stage_disallowed_transition_raises_409(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "confirmation"
        )

    assert exc_info.value.status_code == 409
    assert exc_info.value.code.value == "INVALID_STAGE_TRANSITION"


def test_update_stage_review_to_confirmation_with_empty_candidates_ok(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session, person, item, "review", draft_candidates=[]
    )

    result = service.update_stage(
        db_session, conversation_session.id, person.user_id, "confirmation"
    )

    assert result.current_stage == "confirmation"


def test_update_stage_review_to_confirmation_null_candidates_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session, person, item, "review", draft_candidates=None
    )

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "confirmation"
        )

    assert exc_info.value.status_code == 422


# --- 保存済み候補の型検証(レビュー指摘、Major2) ---


def test_update_stage_review_to_confirmation_dict_candidates_raises_422(db_session):
    """draft_candidatesが配列でなく辞書({})の場合、422になることを確認する。

    {}は空配列[]と同じくイテレートすると0件になるため、配列かどうかの
    明示的な検証がないと素通りしてしまう。
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session, person, item, "review", draft_candidates={}
    )

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "confirmation"
        )

    assert exc_info.value.status_code == 422
    db_session.expire(conversation_session)
    assert conversation_session.current_stage == "review"


def test_update_stage_review_to_confirmation_include_in_record_string_raises_422(
    db_session,
):
    """include_in_recordが文字列("false")の場合、422になることを確認する。

    Python上は非空文字列は真として扱われるため、bool型かどうかの検証が
    ないと不正な値のまま最終確認へ進んでしまう。
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        item,
        "review",
        draft_candidates=[
            {
                "draft_id": str(uuid.uuid4()),
                "text": "内容",
                "category": "person_words",
                "include_in_record": "false",
            }
        ],
    )

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "confirmation"
        )

    assert exc_info.value.status_code == 422
    db_session.expire(conversation_session)
    assert conversation_session.current_stage == "review"


def test_update_stage_review_to_confirmation_category_list_raises_422(db_session):
    """categoryが配列の場合、500ではなく422になることを確認する。

    リストはhashableでないため、型チェックなしで`in frozenset(...)`を行うと
    TypeErrorで500になってしまう。
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        item,
        "review",
        draft_candidates=[
            {
                "draft_id": str(uuid.uuid4()),
                "text": "内容",
                "category": ["person_words"],
                "include_in_record": True,
            }
        ],
    )

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "confirmation"
        )

    assert exc_info.value.status_code == 422
    db_session.expire(conversation_session)
    assert conversation_session.current_stage == "review"


def test_update_stage_review_to_confirmation_uncertain_included_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        item,
        "review",
        draft_candidates=[
            {
                "draft_id": str(uuid.uuid4()),
                "text": "分類できないことば",
                "category": "uncertain",
                "include_in_record": True,
            }
        ],
    )

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "confirmation"
        )

    assert exc_info.value.status_code == 422


def test_update_stage_confirmation_back_to_review(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session, person, item, "confirmation", draft_candidates=[]
    )

    result = service.update_stage(
        db_session, conversation_session.id, person.user_id, "review"
    )

    assert result.current_stage == "review"


def test_update_stage_invalid_value_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "not_a_stage"
        )

    assert exc_info.value.status_code == 422


def test_update_stage_other_user_raises_403(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    with pytest.raises(AppError) as exc_info:
        service.update_stage(
            db_session, conversation_session.id, uuid.uuid4(), "reflection"
        )

    assert exc_info.value.status_code == 403


def test_update_stage_unknown_session_raises_404(db_session):
    person = _create_person(db_session)

    with pytest.raises(AppError) as exc_info:
        service.update_stage(db_session, uuid.uuid4(), person.user_id, "reflection")

    assert exc_info.value.status_code == 404


# --- save_reflection ---


def test_save_reflection_saves_note(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "reflection")

    result = service.save_reflection(
        db_session, conversation_session.id, person.user_id, "話していた内容"
    )

    assert result.conversation_note == "話していた内容"
    assert result.current_stage == "reflection"


def test_save_reflection_blank_normalizes_to_none(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "reflection")

    result = service.save_reflection(
        db_session, conversation_session.id, person.user_id, "   "
    )

    assert result.conversation_note is None


def test_save_reflection_explicit_none(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session,
        person,
        item,
        "reflection",
        conversation_note="前の内容",
    )

    result = service.save_reflection(
        db_session, conversation_session.id, person.user_id, None
    )

    assert result.conversation_note is None


def test_save_reflection_exactly_max_length_ok(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "reflection")

    result = service.save_reflection(
        db_session, conversation_session.id, person.user_id, "あ" * 800
    )

    assert result.conversation_note == "あ" * 800


def test_save_reflection_too_long_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "reflection")

    with pytest.raises(AppError) as exc_info:
        service.save_reflection(
            db_session, conversation_session.id, person.user_id, "あ" * 801
        )

    assert exc_info.value.status_code == 422


def test_save_reflection_wrong_stage_raises_409(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    with pytest.raises(AppError) as exc_info:
        service.save_reflection(
            db_session, conversation_session.id, person.user_id, "内容"
        )

    assert exc_info.value.status_code == 409
    assert exc_info.value.code.value == "INVALID_STAGE"


# --- save_draft ---


def _candidate(
    category="person_words", include_in_record=True, text="候補の内容", draft_id=None
):
    return {
        "draft_id": draft_id or str(uuid.uuid4()),
        "text": text,
        "category": category,
        "include_in_record": include_in_record,
    }


def test_save_draft_saves_candidates(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(), _candidate(category="family_insight")]

    result = service.save_draft(
        db_session, conversation_session.id, person.user_id, candidates
    )

    assert result.draft_candidates == candidates
    assert result.current_stage == "review"


def test_save_draft_empty_list_ok(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")

    result = service.save_draft(db_session, conversation_session.id, person.user_id, [])

    assert result.draft_candidates == []


def test_save_draft_allows_uncertain_included(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(category="uncertain", include_in_record=True)]

    result = service.save_draft(
        db_session, conversation_session.id, person.user_id, candidates
    )

    assert result.draft_candidates == candidates


def test_save_draft_wrong_stage_raises_409(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, [_candidate()]
        )

    assert exc_info.value.status_code == 409
    assert exc_info.value.code.value == "INVALID_STAGE"


def test_save_draft_missing_key_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [{"draft_id": str(uuid.uuid4()), "text": "内容"}]

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    assert exc_info.value.status_code == 422


def test_save_draft_invalid_draft_id_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(draft_id="not-a-uuid")]

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    assert exc_info.value.status_code == 422


def test_save_draft_duplicate_draft_id_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    same_id = str(uuid.uuid4())
    candidates = [_candidate(draft_id=same_id), _candidate(draft_id=same_id)]

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    assert exc_info.value.status_code == 422


def test_save_draft_invalid_category_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(category="not_a_category")]

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    assert exc_info.value.status_code == 422


def test_save_draft_blank_text_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(text="   ")]

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    assert exc_info.value.status_code == 422


def test_save_draft_text_too_long_raises_422(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(text="あ" * 301)]

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    assert exc_info.value.status_code == 422


def test_save_draft_invalid_candidate_keeps_stage_unchanged(db_session):
    """不正な候補で422になった場合、current_stageが変わらないことを確認する。

    (レビュー指摘③の一部)
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(text="あ" * 301)]

    with pytest.raises(AppError):
        service.save_draft(
            db_session, conversation_session.id, person.user_id, candidates
        )

    db_session.expire(conversation_session)
    assert conversation_session.current_stage == "review"
    assert conversation_session.draft_candidates is None


def test_save_draft_text_exactly_max_length_ok(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [_candidate(text="あ" * 300)]

    result = service.save_draft(
        db_session, conversation_session.id, person.user_id, candidates
    )

    assert result.draft_candidates[0]["text"] == "あ" * 300


def test_save_draft_other_user_raises_403(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")

    with pytest.raises(AppError) as exc_info:
        service.save_draft(
            db_session, conversation_session.id, uuid.uuid4(), [_candidate()]
        )

    assert exc_info.value.status_code == 403


def test_save_draft_unknown_session_raises_404(db_session):
    person = _create_person(db_session)

    with pytest.raises(AppError) as exc_info:
        service.save_draft(db_session, uuid.uuid4(), person.user_id, [_candidate()])

    assert exc_info.value.status_code == 404


# --- 競合更新の防止(レビュー指摘①) ---


def test_update_stage_acquires_row_lock(db_session):
    """update_stageが、対象行をFOR UPDATE付きで取得することを確認する。

    db_sessionはcommitせずロールバックする方針(テスト間の独立性のため)のため、
    別接続を使った実際の待機・競合確認とは相性が悪い。代わりに、発行される
    SQLにFOR UPDATEが含まれることを確認し、行ロックを取得していることを示す。
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    statements: list[str] = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", capture)
    try:
        service.update_stage(
            db_session, conversation_session.id, person.user_id, "reflection"
        )
    finally:
        event.remove(engine, "before_cursor_execute", capture)

    assert any("FOR UPDATE" in statement.upper() for statement in statements)


def test_save_draft_after_stale_reference_rejects_with_invalid_stage():
    """所有者確認等で先に読み込んだ参照(A)を保持したまま、別接続(B)が
    stageをconfirmationへ更新・commitした後にAでsave_draftを呼んでも、
    古い値(review)のまま誤って成功せず、409 INVALID_STAGEになり、
    保存済みdraftも変わらないことを確認する。

    (複数名のレビュー指摘)

    db_sessionは全テスト共通の未commit取引のため、別接続からは対象行が
    見えず、この問題を再現できない。このテストだけは専用にSessionLocal()
    でcommitしてデータを用意し、2つの独立した接続を使う。

    ロックの奪い合い(待機)は起きないため、スレッドは不要。Aは最初に
    ロックなしで読み込むだけなので、Bのロック取得・commitを妨げない。
    """
    original_candidate = _candidate()
    theme_id = 9905
    item_id = 9905

    setup_session = SessionLocal()
    try:
        user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
        setup_session.add(user)
        setup_session.flush()
        person = Person(
            user_id=user.id, display_name="テスト太郎", relationship="mother"
        )
        setup_session.add(person)
        setup_session.flush()
        theme = AcpTheme(
            id=theme_id,
            code="stale_ref_theme",
            name="古い参照検証用テーマ",
            sort_order=theme_id,
        )
        setup_session.add(theme)
        setup_session.flush()
        item = AcpItem(
            id=item_id,
            theme_id=theme_id,
            code="stale_ref_item",
            name="古い参照検証用項目",
            item_type="subtopic",
            sort_order=1,
        )
        setup_session.add(item)
        setup_session.flush()
        conversation_session = ConversationSession(
            person_id=person.id,
            selected_item_id=item_id,
            opening_phrase="話しかけ方",
            current_stage="review",
            draft_candidates=[original_candidate],
        )
        setup_session.add(conversation_session)
        setup_session.flush()
        setup_session.commit()
        session_id = conversation_session.id
        user_id = user.id
        person_id = person.id
    finally:
        setup_session.close()

    session_a = SessionLocal()
    try:
        # session_aで所有者確認と同じ読み込みを行い、参照(review)を保持する。
        held_reference = get_owned_conversation_session(session_a, user_id, session_id)
        assert held_reference.current_stage == "review"

        # 別接続(session_b)でstageをconfirmationへ進め、commitする。
        session_b = SessionLocal()
        try:
            service.update_stage(session_b, session_id, user_id, "confirmation")
            session_b.commit()
        finally:
            session_b.close()

        # session_aは古い参照(review)を持ったまま、save_draftを呼ぶ。
        with pytest.raises(AppError) as exc_info:
            service.save_draft(
                session_a, session_id, user_id, [_candidate(text="新しい内容")]
            )

        assert exc_info.value.status_code == 409
        assert exc_info.value.code.value == "INVALID_STAGE"
    finally:
        session_a.rollback()
        session_a.close()
        verify_session = SessionLocal()
        try:
            saved = verify_session.get(ConversationSession, session_id)
            assert saved.current_stage == "confirmation"
            assert saved.draft_candidates == [original_candidate]
        finally:
            verify_session.close()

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


def test_concurrent_stage_update_and_draft_save_rejects_stale_write():
    """stage更新とdraft保存が競合しても、不正な更新が成立しないことを確認する。

    (レビュー指摘①)

    db_sessionは全テスト共通の未commit取引のため、別接続からは対象行が見えず
    実際の競合を再現できない。このテストだけは専用にSessionLocal()でcommitして
    テストデータを用意し、2つの独立した接続(session_a・session_b)を使って、
    実際に行ロックを衝突させる。他のテストと衝突しないよう専用のID・専用の
    後始末を行う。

    流れ:
    1. スレッドAがupdate_stageでreview→confirmationへ進め、あえてcommitせず
       行ロックを保持し続ける。
    2. スレッドBがsave_draftを呼び、Aのロックが解放されるまでブロックされる
       ことを確認する(ここで初めて「競合」を実際に再現できたと言える)。
    3. Aがcommitしてロックを解放すると、Bはロック取得後に最新状態
       (current_stage = confirmation)を読み直し、古い前提(review)のまま
       保存しようとしていたdraftを409 INVALID_STAGEとして拒否する。
    4. DB上のcurrent_stageとdraft_candidatesが、Bの内容で上書きされて
       いないことを確認する。
    """
    original_candidate = _candidate()
    theme_id = 9901
    item_id = 9901

    setup_session = SessionLocal()
    try:
        user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
        setup_session.add(user)
        setup_session.flush()
        person = Person(
            user_id=user.id, display_name="テスト太郎", relationship="mother"
        )
        setup_session.add(person)
        setup_session.flush()
        theme = AcpTheme(
            id=theme_id,
            code="lock_test_theme",
            name="ロック検証用テーマ",
            sort_order=theme_id,
        )
        setup_session.add(theme)
        setup_session.flush()
        item = AcpItem(
            id=item_id,
            theme_id=theme_id,
            code="lock_test_item",
            name="ロック検証用項目",
            item_type="subtopic",
            sort_order=1,
        )
        setup_session.add(item)
        setup_session.flush()
        conversation_session = ConversationSession(
            person_id=person.id,
            selected_item_id=item_id,
            opening_phrase="話しかけ方",
            current_stage="review",
            draft_candidates=[original_candidate],
        )
        setup_session.add(conversation_session)
        setup_session.flush()
        setup_session.commit()
        session_id = conversation_session.id
        user_id = user.id
        person_id = person.id
    finally:
        setup_session.close()

    session_a = SessionLocal()
    session_b = SessionLocal()
    lock_acquired = threading.Event()
    release_lock = threading.Event()
    result: dict = {}

    def hold_lock_then_confirm():
        service.update_stage(session_a, session_id, user_id, "confirmation")
        lock_acquired.set()
        release_lock.wait(timeout=5)
        session_a.commit()

    def try_save_draft():
        try:
            service.save_draft(
                session_b, session_id, user_id, [_candidate(text="新しい内容")]
            )
        except AppError as error:
            result["error"] = error

    thread_a = threading.Thread(target=hold_lock_then_confirm)
    thread_b = threading.Thread(target=try_save_draft)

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
    # (次回以降のテスト実行で、固定IDの重複エラーを起こさないため)。
    try:
        assert not thread_a.is_alive(), "スレッドAが時間内に終了しなかった"
        assert not thread_b.is_alive(), "スレッドBが時間内に終了しなかった"

        session_b.rollback()

        assert "error" in result, (
            "save_draftが競合後もエラーにならなかった(不正な更新の恐れ)"
        )
        assert result["error"].status_code == 409
        assert result["error"].code.value == "INVALID_STAGE"

        confirm_session = SessionLocal()
        try:
            saved = confirm_session.get(ConversationSession, session_id)
            assert saved.current_stage == "confirmation"
            assert saved.draft_candidates == [original_candidate]
        finally:
            confirm_session.close()
    finally:
        session_a.close()
        session_b.close()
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


def test_concurrent_discard_and_save_draft_returns_404_not_500():
    """所有者確認後、ロック取得までにsessionが削除された場合、
    save_draftが500ではなく404になることを確認する。

    (レビュー指摘、Major1)

    db_sessionは全テスト共通の未commit取引のため、別接続からは対象行が見えず
    実際の削除との競合を再現できない。このテストだけは専用にSessionLocal()で
    commitしてデータを用意し、2つの独立した接続(session_a・session_b)を使って、
    実際に削除と保存を競合させる。

    流れ:
    1. スレッドAがdiscard_sessionで行ロックを取得し、あえてcommitせず
       保持し続ける(削除自体もまだ確定していない)。
    2. スレッドBがsave_draftを呼び、Aのロックが解放されるまでブロックされる
       ことを確認する(所有者確認のSELECTはブロックされず通過し、ロック取得
       のSELECT FOR UPDATEでブロックされる)。
    3. Aがcommitして削除を確定・ロックを解放すると、Bはロック取得を試みるが
       対象行がすでに存在しないため、404 NOT_FOUNDになる(修正前は
       scalar_one()の例外により500になっていた)。
    """
    original_candidate = _candidate()
    theme_id = 9903
    item_id = 9903

    setup_session = SessionLocal()
    try:
        user = User(firebase_uid=f"test-uid-{uuid.uuid4()}")
        setup_session.add(user)
        setup_session.flush()
        person = Person(
            user_id=user.id, display_name="テスト太郎", relationship="mother"
        )
        setup_session.add(person)
        setup_session.flush()
        theme = AcpTheme(
            id=theme_id,
            code="delete_race_theme",
            name="削除競合検証用テーマ",
            sort_order=theme_id,
        )
        setup_session.add(theme)
        setup_session.flush()
        item = AcpItem(
            id=item_id,
            theme_id=theme_id,
            code="delete_race_item",
            name="削除競合検証用項目",
            item_type="subtopic",
            sort_order=1,
        )
        setup_session.add(item)
        setup_session.flush()
        conversation_session = ConversationSession(
            person_id=person.id,
            selected_item_id=item_id,
            opening_phrase="話しかけ方",
            current_stage="review",
            draft_candidates=[original_candidate],
        )
        setup_session.add(conversation_session)
        setup_session.flush()
        setup_session.commit()
        session_id = conversation_session.id
        user_id = user.id
        person_id = person.id
    finally:
        setup_session.close()

    session_a = SessionLocal()
    session_b = SessionLocal()
    lock_acquired = threading.Event()
    release_lock = threading.Event()
    result: dict = {}

    def hold_lock_then_discard():
        service.discard_session(session_a, session_id, user_id)
        lock_acquired.set()
        release_lock.wait(timeout=5)
        session_a.commit()

    def try_save_draft():
        try:
            service.save_draft(
                session_b, session_id, user_id, [_candidate(text="新しい内容")]
            )
        except AppError as error:
            result["error"] = error

    thread_a = threading.Thread(target=hold_lock_then_discard)
    thread_b = threading.Thread(target=try_save_draft)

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

    try:
        assert not thread_a.is_alive(), "スレッドAが時間内に終了しなかった"
        assert not thread_b.is_alive(), "スレッドBが時間内に終了しなかった"

        session_b.rollback()

        assert "error" in result, "削除との競合後も、save_draftが例外にならなかった"
        assert result["error"].status_code == 404
        assert result["error"].code.value == "NOT_FOUND"
    finally:
        session_a.close()
        session_b.close()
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


# --- 保存失敗時のデータ保持(レビュー指摘③の一部) ---


def test_save_reflection_does_not_persist_when_flush_fails(db_session, monkeypatch):
    """flush失敗時、conversation_noteが保存前の内容のまま残ることを確認する。

    (レビュー指摘、Major3)

    flush全体を無条件に失敗させると、所有者確認のSELECT時に発生する自動flush
    (autoflush)で止まってしまい、conversation_noteの更新処理に到達しないまま
    テストが成立してしまう。ここでは実際に変更(dirty)があるときのflushだけを
    失敗させ、更新処理へ確実に到達させてから保持を確認する。
    """
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(
        db_session, person, item, "reflection", conversation_note="元の内容"
    )
    db_session.flush()

    real_flush = db_session.flush

    def failing_flush(*args, **kwargs):
        if db_session.dirty or db_session.new or db_session.deleted:
            raise RuntimeError("simulated flush failure")
        return real_flush(*args, **kwargs)

    monkeypatch.setattr(db_session, "flush", failing_flush)

    with pytest.raises(RuntimeError):
        service.save_reflection(
            db_session, conversation_session.id, person.user_id, "新しい内容"
        )

    monkeypatch.undo()
    db_session.expire(conversation_session)
    assert conversation_session.conversation_note == "元の内容"


# --- update_stage 検証: draftとの連携 ---


def test_update_stage_review_to_confirmation_allows_saved_draft(db_session):
    """save_draftで保存した候補が、そのままconfirmation遷移の検証を通ることを確認する。"""
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "review")
    candidates = [
        _candidate(),
        _candidate(category="uncertain", include_in_record=False),
    ]
    service.save_draft(db_session, conversation_session.id, person.user_id, candidates)

    result = service.update_stage(
        db_session, conversation_session.id, person.user_id, "confirmation"
    )

    assert result.current_stage == "confirmation"


# --- discard_session ---


def test_discard_session_deletes_row(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")
    session_id = conversation_session.id

    service.discard_session(db_session, session_id, person.user_id)

    assert db_session.get(ConversationSession, session_id) is None


def test_discard_session_other_user_raises_403(db_session):
    person = _create_person(db_session)
    item = _create_item(db_session)
    conversation_session = _create_session(db_session, person, item, "proposal")

    with pytest.raises(AppError) as exc_info:
        service.discard_session(db_session, conversation_session.id, uuid.uuid4())

    assert exc_info.value.status_code == 403


def test_discard_session_unknown_raises_404(db_session):
    person = _create_person(db_session)

    with pytest.raises(AppError) as exc_info:
        service.discard_session(db_session, uuid.uuid4(), person.user_id)

    assert exc_info.value.status_code == 404
