"""固定マスタ・開発用の架空データの投入と、開発用データの初期化。

実行例（backend/ ディレクトリで）:
    python -m scripts.seed master       # 固定マスタを投入（再実行しても重複しない）
    python -m scripts.seed demo         # 架空データを投入（再実行しても重複しない）
    python -m scripts.seed all          # master + demo
    python -m scripts.seed reset-demo   # 架空データだけ削除（開発環境のみ）

固定マスタの値は docs/design/database-design.md 6.8 が正本。
"""

import os
import sys

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db.models import (
    AcpItem,
    AcpRecord,
    AcpTheme,
    ConversationRecord,
    ConversationSession,
    PaymentPurchase,
    Person,
    StripeWebhookEvent,
    User,
    UserPlanState,
)

# (id, code, name, sort_order)
THEMES = [
    (1, "theme_1", "大切にしていること・自分らしさ", 1),
    (2, "theme_2", "気がかり・心配なこと", 2),
    (3, "theme_3", "これからの自分・これからやりたいこと", 3),
    (4, "theme_4", "これからの暮らし・過ごし方", 4),
    (5, "theme_5", "重い病気になったときに大切にしたいこと", 5),
    (6, "theme_6", "信頼できる人・伝えておきたいこと", 6),
]

# (theme_id, item_type, name)。並び順(sort_order)はテーマ内の記載順、
# acp_items.id はこのリストの記載順に 1〜22 を割り当てる。
# 項目の追加は末尾に足すこと（途中に挿入するとIDがずれる）。
_ITEMS = [
    (1, "subtopic", "大切にしている時間や過ごし方"),
    (1, "subtopic", "大切な人とのつながり"),
    (1, "subtopic", "自分らしいと感じること"),
    (1, "subtopic", "自分で決めたい・大切にしたいこと"),
    (1, "subtopic", "自分が担っている役割"),
    (2, "subtopic", "これから気がかりなこと"),
    (2, "subtopic", "できなくなると困ること"),
    (2, "subtopic", "人に頼ることへの気がかり"),
    (3, "subtopic", "これからやってみたいこと"),
    (3, "subtopic", "これから楽しみにしていること"),
    (3, "subtopic", "これからどんなふうに過ごしていきたいか"),
    (4, "subtopic", "暮らしの中で守りたいこと"),
    (4, "subtopic", "手助けを受けるときに大切なこと"),
    (4, "subtopic", "過ごす場所で大切にしたいこと"),
    (4, "subtopic", "暮らしが変わったときに優先したいこと"),
    (5, "step", "「もしものとき」について考えた経験"),
    (5, "step", "重い病気になっても大切にしたいこと"),
    (5, "step", "自分らしく過ごすうえで大切なこと・つらいと感じる状態"),
    (5, "step", "命の長さと過ごし方について大切にしたいこと"),
    (6, "step", "自分のことを分かっていてほしい人について考える"),
    (6, "step", "その人に何を、どこまで伝えておきたいか"),
    (6, "step", "自分が話せないとき、どのように考えてほしいか"),
]


def _build_items():
    """(id, theme_id, code, name, item_type, sort_order) のリストを作る。"""
    items = []
    counters: dict[int, int] = {}
    for item_id, (theme_id, item_type, name) in enumerate(_ITEMS, start=1):
        sort_order = counters.get(theme_id, 0) + 1
        counters[theme_id] = sort_order
        kind = "item" if item_type == "subtopic" else "step"
        code = f"theme_{theme_id}_{kind}_{sort_order}"
        items.append((item_id, theme_id, code, name, item_type, sort_order))
    return items


ITEMS = _build_items()

# 開発・デモ用の架空データ（実在の人物・情報は使わない）
# デモ用Firebaseアカウントのuidは環境変数で受け取る。未設定なら仮の値を使う。
DEMO_FIREBASE_UID = os.environ.get("DEMO_FIREBASE_UID", "demo-firebase-uid")
DEMO_PERSON_NAME = "Demo Person"
DEMO_PERSON_RELATIONSHIP = "mother"


def seed_master(session: Session) -> None:
    """固定マスタを投入する。idが同じ行は上書きするので、何度実行しても重複しない。
    commitは呼び出し側で行う。
    """
    theme_rows = [
        {"id": i, "code": code, "name": name, "sort_order": order}
        for i, code, name, order in THEMES
    ]
    stmt = insert(AcpTheme).values(theme_rows)
    session.execute(
        stmt.on_conflict_do_update(
            index_elements=["id"],
            set_={
                "code": stmt.excluded.code,
                "name": stmt.excluded.name,
                "sort_order": stmt.excluded.sort_order,
            },
        )
    )

    item_rows = [
        {
            "id": i,
            "theme_id": theme_id,
            "code": code,
            "name": name,
            "item_type": item_type,
            "sort_order": order,
        }
        for i, theme_id, code, name, item_type, order in ITEMS
    ]
    stmt = insert(AcpItem).values(item_rows)
    session.execute(
        stmt.on_conflict_do_update(
            index_elements=["id"],
            set_={
                "theme_id": stmt.excluded.theme_id,
                "code": stmt.excluded.code,
                "name": stmt.excluded.name,
                "item_type": stmt.excluded.item_type,
                "sort_order": stmt.excluded.sort_order,
            },
        )
    )


def seed_demo(session: Session) -> None:
    """デモ用のユーザーと架空の本人1名を投入する。既にあれば何もしない。
    commitは呼び出し側で行う。
    """
    user = session.scalar(select(User).where(User.firebase_uid == DEMO_FIREBASE_UID))
    if user is None:
        user = User(firebase_uid=DEMO_FIREBASE_UID)
        session.add(user)
        session.flush()
    state = session.get(UserPlanState, user.id)
    if state is None:
        state = UserPlanState(user_id=user.id, selection_epoch=0)
        session.add(state)
        session.flush()

    person = session.scalar(
        select(Person).where(
            Person.user_id == user.id, Person.display_name == DEMO_PERSON_NAME
        )
    )
    if person is None:
        person = Person(
            user_id=user.id,
            display_name=DEMO_PERSON_NAME,
            relationship=DEMO_PERSON_RELATIONSHIP,
        )
        session.add(person)
        session.flush()
    if state.free_person_id is None and state.selection_epoch == 0:
        state.free_person_id = person.id
        state.free_selection_epoch = 0


def reset_demo(session: Session) -> None:
    """デモ用ユーザー（DEMO_FIREBASE_UID）に紐づくデータをすべて削除する。
    固定マスタは消さない。外部キーがRESTRICTなので、参照する側から順に消す。
    commitは呼び出し側で行う。
    """
    user = session.scalar(select(User).where(User.firebase_uid == DEMO_FIREBASE_UID))
    if user is None:
        return
    person_ids = select(Person.id).where(Person.user_id == user.id)
    record_ids = select(ConversationRecord.id).where(
        ConversationRecord.person_id.in_(person_ids)
    )
    purchase_ids = select(PaymentPurchase.id).where(PaymentPurchase.user_id == user.id)
    session.execute(
        delete(ConversationSession).where(ConversationSession.person_id.in_(person_ids))
    )
    session.execute(
        delete(AcpRecord).where(AcpRecord.conversation_record_id.in_(record_ids))
    )
    session.execute(
        delete(ConversationRecord).where(ConversationRecord.person_id.in_(person_ids))
    )
    session.execute(
        delete(StripeWebhookEvent).where(
            StripeWebhookEvent.purchase_id.in_(purchase_ids)
        )
    )
    session.execute(delete(UserPlanState).where(UserPlanState.user_id == user.id))
    session.execute(delete(PaymentPurchase).where(PaymentPurchase.user_id == user.id))
    session.execute(delete(Person).where(Person.user_id == user.id))
    session.execute(delete(User).where(User.id == user.id))


def main(argv: list[str]) -> int:
    command = argv[1] if len(argv) > 1 else ""
    if command not in ("master", "demo", "all", "reset-demo"):
        print("使い方: python -m scripts.seed [master|demo|all|reset-demo]")
        return 2

    # 架空データを投入・削除する操作は開発環境でのみ実行する（masterは対象外）
    if (
        command in ("demo", "all", "reset-demo")
        and os.environ.get("APP_ENV") != "development"
    ):
        print(f"{command} は APP_ENV=development のときだけ実行できます。")
        return 1

    from app.db.session import SessionLocal

    with SessionLocal() as session:
        if command in ("master", "all"):
            seed_master(session)
        if command in ("demo", "all"):
            seed_demo(session)
        if command == "reset-demo":
            print(f"デモ用データ（firebase_uid={DEMO_FIREBASE_UID}）を削除します。")
            reset_demo(session)
        session.commit()
    print(f"完了: {command}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
