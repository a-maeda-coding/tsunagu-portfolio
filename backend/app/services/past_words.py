"""過去の「大切なことば」候補の取得。

Issue #57。API設計9.1節、DB設計13・15節に対応する。

対象は、同じ本人・同じテーマ・category = person_words・親の会話記録が取消されていない
acp_recordsに限る。テーマはselected_item_id → acp_items.theme_idの経路で判定する。
"""

import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import AcpItem, AcpRecord, ConversationRecord
from app.services.acp_masters import get_theme
from app.services.authorization import get_owned_person

# API設計9.1節。候補として返す「大切なことば」(acp_records)の最大件数。
_MAX_PAST_WORDS = 3


def list_past_words(
    session: Session, person_id: uuid.UUID, user_id: uuid.UUID, theme_id: int
) -> list[tuple[uuid.UUID, str, datetime]]:
    """対象本人・テーマの過去の「大切なことば」を新しい順に最大3件返す。

    各要素は(acp_records.id, text, 親のconversation_records.created_at)。

    本人が存在しなければ404、他ユーザーの本人なら403、テーマが存在しなければ404。
    該当がなければ空リストを返す。
    """
    get_owned_person(session, user_id, person_id)
    get_theme(session, theme_id)

    rows = session.execute(
        select(AcpRecord.id, AcpRecord.text, ConversationRecord.created_at)
        .join(
            ConversationRecord,
            ConversationRecord.id == AcpRecord.conversation_record_id,
        )
        .join(AcpItem, AcpItem.id == ConversationRecord.selected_item_id)
        .where(
            ConversationRecord.person_id == person_id,
            ConversationRecord.invalidated_at.is_(None),
            AcpItem.theme_id == theme_id,
            AcpRecord.category == "person_words",
        )
        # 親の作成日時が同じ場合も順序が揺れないよう、会話記録IDで並びを固定する
        .order_by(
            ConversationRecord.created_at.desc(),
            ConversationRecord.id,
            AcpRecord.sort_order,
        )
        .limit(_MAX_PAST_WORDS)
    ).all()
    return [(record_id, text, recorded_at) for record_id, text, recorded_at in rows]
