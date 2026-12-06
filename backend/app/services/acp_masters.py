"""ACP固定マスタ(acp_themes・acp_items)の取得。

Issue #57。API設計8.1・8.2節、DB設計6.8節に対応する。

固定マスタのため、作成・更新・削除は行わない。
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, ErrorCode
from app.db.models import AcpItem, AcpTheme

# acp_themes.idはSMALLINTのため、範囲外の整数はDBへ渡さず存在しないものとして扱う。
_SMALLINT_MAX = 32767


def list_themes(session: Session) -> list[AcpTheme]:
    """テーマ一覧をsort_order昇順で返す。"""
    return list(session.scalars(select(AcpTheme).order_by(AcpTheme.sort_order)))


def get_theme(session: Session, theme_id: int) -> AcpTheme:
    """テーマを返す。存在しなければ404/NOT_FOUNDとする。"""
    theme = session.get(AcpTheme, theme_id) if abs(theme_id) <= _SMALLINT_MAX else None
    if theme is None:
        raise AppError(404, ErrorCode.NOT_FOUND)
    return theme


def get_theme_with_items(
    session: Session, theme_id: int
) -> tuple[AcpTheme, list[AcpItem]]:
    """テーマと、そのテーマの小項目／STEPをsort_order昇順で返す。

    テーマが存在しなければ404/NOT_FOUNDとする。
    """
    theme = get_theme(session, theme_id)
    items = list(
        session.scalars(
            select(AcpItem)
            .where(AcpItem.theme_id == theme_id)
            .order_by(AcpItem.sort_order)
        )
    )
    return theme, items
