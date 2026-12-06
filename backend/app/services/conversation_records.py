"""正式な会話記録の一覧・詳細・取消。

Issue #60。API設計11.1〜11.3節、DB設計13・15節に対応する。

取消は物理削除ではなく、conversation_records.invalidated_atを設定する論理削除。
取消済みの記録は、一覧・詳細の対象外とする(親が取消済みなら配下のacp_recordsも対象外)。
各関数はSessionを受け取り、commitは呼び出し側(APIのDependency等)で行う。
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import AcpItem, AcpRecord, AcpTheme, ConversationRecord
from app.services.authorization import get_owned_conversation_record, get_owned_person

_PERSON_WORDS = "person_words"
_FAMILY_INSIGHT = "family_insight"


@dataclass(frozen=True)
class RecordSummary:
    """記録一覧の1件分。"""

    record: ConversationRecord
    theme: AcpTheme
    item: AcpItem
    person_words: list[str]
    has_reflection_only: bool


@dataclass(frozen=True)
class RecordDetail:
    """記録詳細。acp_recordsはsort_order順。"""

    record: ConversationRecord
    theme: AcpTheme
    item: AcpItem
    person_words: list[AcpRecord]
    family_insights: list[AcpRecord]


def list_records(
    session: Session,
    person_id: uuid.UUID,
    user_id: uuid.UUID,
    limit: int | None,
    has_person_words: bool,
) -> list[RecordSummary]:
    """対象本人の有効な会話記録を新しい順に返す(API設計11.1節)。

    has_person_wordsがTrueなら、person_wordsを1件以上含む記録だけに絞る。
    limitがあれば、絞り込みと並び替えのあとで件数を制限する。

    本人が存在しなければ404、他ユーザーの本人なら403。該当がなければ空リスト。
    """
    get_owned_person(session, user_id, person_id)

    statement = (
        select(ConversationRecord, AcpTheme, AcpItem)
        .join(AcpItem, AcpItem.id == ConversationRecord.selected_item_id)
        .join(AcpTheme, AcpTheme.id == AcpItem.theme_id)
        .where(
            ConversationRecord.person_id == person_id,
            ConversationRecord.invalidated_at.is_(None),
        )
    )
    if has_person_words:
        statement = statement.where(
            exists().where(
                AcpRecord.conversation_record_id == ConversationRecord.id,
                AcpRecord.category == _PERSON_WORDS,
            )
        )
    # 作成日時が同じ場合も順序が揺れないよう、会話記録IDで並びを固定する
    statement = statement.order_by(
        ConversationRecord.created_at.desc(), ConversationRecord.id
    )
    if limit is not None:
        statement = statement.limit(limit)
    rows = session.execute(statement).all()

    # 記録ごとにacp_recordsを取りに行かず、まとめて1回で取得する
    acp_records_by_record: dict[uuid.UUID, list[AcpRecord]] = {}
    if rows:
        acp_records = session.scalars(
            select(AcpRecord)
            .where(AcpRecord.conversation_record_id.in_([row[0].id for row in rows]))
            .order_by(AcpRecord.sort_order)
        ).all()
        for acp_record in acp_records:
            acp_records_by_record.setdefault(
                acp_record.conversation_record_id, []
            ).append(acp_record)

    summaries: list[RecordSummary] = []
    for record, theme, item in rows:
        entries = acp_records_by_record.get(record.id, [])
        summaries.append(
            RecordSummary(
                record=record,
                theme=theme,
                item=item,
                person_words=[
                    entry.text for entry in entries if entry.category == _PERSON_WORDS
                ],
                # 分類を問わず、ACP記録が1件もない場合だけTrue
                has_reflection_only=not entries,
            )
        )
    return summaries


def get_record_detail(
    session: Session, record_id: uuid.UUID, user_id: uuid.UUID
) -> RecordDetail:
    """会話記録の詳細を返す(API設計11.2節)。

    記録が存在しなければ404、他ユーザーの記録なら403、取消済みなら404。
    """
    record = get_owned_conversation_record(session, user_id, record_id)
    if record.invalidated_at is not None:
        raise AppError(404, ErrorCode.NOT_FOUND)

    item, theme = session.execute(
        select(AcpItem, AcpTheme)
        .join(AcpTheme, AcpTheme.id == AcpItem.theme_id)
        .where(AcpItem.id == record.selected_item_id)
    ).one()
    acp_records = session.scalars(
        select(AcpRecord)
        .where(AcpRecord.conversation_record_id == record.id)
        .order_by(AcpRecord.sort_order)
    ).all()
    return RecordDetail(
        record=record,
        theme=theme,
        item=item,
        person_words=[r for r in acp_records if r.category == _PERSON_WORDS],
        family_insights=[r for r in acp_records if r.category == _FAMILY_INSIGHT],
    )


def invalidate_record(
    session: Session, record_id: uuid.UUID, user_id: uuid.UUID
) -> ConversationRecord:
    """会話記録を取り消す(API設計11.3節)。取消済みなら、既存の取消日時を保つ。

    記録が存在しなければ404、他ユーザーの記録なら403。

    同時に取消Requestが来ても最初のinvalidated_atを保つため、書き込む直前に
    行ロックを取得して、取消済みかどうかを確認し直す。
    populate_existing=Trueは、get_owned_conversation_record()がロックなしで先に
    読み込んだ値(未取消)がSessionのidentity mapに残っていても、必ずロック取得後の
    最新値で判定するための指定(conversation_sessions.pyのlock_conversation_session()
    と同じ方針)。
    """
    get_owned_conversation_record(session, user_id, record_id)
    record = session.execute(
        select(ConversationRecord)
        .where(ConversationRecord.id == record_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one()
    if record.invalidated_at is None:
        record.invalidated_at = datetime.now(UTC)
        session.flush()
    return record
