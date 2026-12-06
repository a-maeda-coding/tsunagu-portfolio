"""ログインユーザー(users)の取得と同期。"""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db.models import User, UserPlanState


def get_user_by_firebase_uid(session: Session, firebase_uid: str) -> User | None:
    return session.scalar(select(User).where(User.firebase_uid == firebase_uid))


def sync_user(session: Session, firebase_uid: str) -> tuple[User, bool]:
    """firebase_uidに対応するユーザーを返す。存在しなければ作成する。

    戻り値は(ユーザー, 新規作成したか)。同時に呼ばれても重複作成しないよう、
    users.firebase_uidのUNIQUE制約とON CONFLICT DO NOTHINGを使う。
    後から実行された側は、先に作成された行の確定を待ってから既存ユーザーを返す。
    """
    created_id = session.scalar(
        insert(User)
        .values(firebase_uid=firebase_uid)
        .on_conflict_do_nothing(index_elements=[User.firebase_uid])
        .returning(User.id)
    )
    user = get_user_by_firebase_uid(session, firebase_uid)
    if user is None:
        # 作成直後・競合直後のどちらでも行は存在するはずなので、想定外として扱う
        raise RuntimeError("synced user was not found")
    session.execute(
        insert(UserPlanState)
        .values(user_id=user.id, selection_epoch=0)
        .on_conflict_do_nothing(index_elements=[UserPlanState.user_id])
    )
    session.commit()
    session.refresh(user)
    return user, created_id is not None
