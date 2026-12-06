"""本人・途中会話・正式な会話記録の所有者確認(API設計3.3、セキュリティ設計3.2)。

いずれも対象のpersons.user_idとログインユーザーのDB IDを比較する。
対象が存在しなければ404/NOT_FOUND、他ユーザーのものなら403/ACCESS_DENIEDとする。
取消済みかどうか・stage等の操作条件は、各APIの業務処理で確認する。
"""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import ConversationRecord, ConversationSession, Person


def _ensure_owner(owner_user_id: uuid.UUID, user_id: uuid.UUID) -> None:
    if owner_user_id != user_id:
        raise AppError(403, ErrorCode.ACCESS_DENIED)


def get_owned_person(
    session: Session, user_id: uuid.UUID, person_id: uuid.UUID
) -> Person:
    person = session.get(Person, person_id)
    if person is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    _ensure_owner(person.user_id, user_id)
    return person


def get_owned_conversation_session(
    session: Session, user_id: uuid.UUID, session_id: uuid.UUID
) -> ConversationSession:
    row = session.execute(
        select(ConversationSession, Person.user_id)
        .join(Person, Person.id == ConversationSession.person_id)
        .where(ConversationSession.id == session_id)
    ).one_or_none()
    if row is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    conversation_session, owner_user_id = row
    _ensure_owner(owner_user_id, user_id)
    return conversation_session


def get_owned_conversation_record(
    session: Session, user_id: uuid.UUID, record_id: uuid.UUID
) -> ConversationRecord:
    row = session.execute(
        select(ConversationRecord, Person.user_id)
        .join(Person, Person.id == ConversationRecord.person_id)
        .where(ConversationRecord.id == record_id)
    ).one_or_none()
    if row is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    conversation_record, owner_user_id = row
    _ensure_owner(owner_user_id, user_id)
    return conversation_record
