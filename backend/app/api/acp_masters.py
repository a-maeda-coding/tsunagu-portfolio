"""ACPマスタ(テーマ・小項目／STEP)のendpoint(API設計8.1・8.2節)。

固定マスタは本人データを含まないため、所有者確認は行わない。
認証は他の業務APIと同じくget_current_userで確認する。
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.schemas.acp_masters import (
    AcpItemSummary,
    AcpThemeDetail,
    AcpThemeItemsResponse,
    AcpThemesResponse,
    AcpThemeSummary,
)
from app.services import acp_masters as service

router = APIRouter(dependencies=[Depends(get_current_user)])


@router.get("/acp-themes", response_model=AcpThemesResponse)
def list_acp_themes(
    db: Annotated[Session, Depends(get_db)],
) -> AcpThemesResponse:
    themes = service.list_themes(db)
    return AcpThemesResponse(
        themes=[AcpThemeSummary.model_validate(theme) for theme in themes]
    )


@router.get("/acp-themes/{theme_id}/items", response_model=AcpThemeItemsResponse)
def list_acp_theme_items(
    theme_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> AcpThemeItemsResponse:
    theme, items = service.get_theme_with_items(db, theme_id)
    return AcpThemeItemsResponse(
        theme=AcpThemeDetail.model_validate(theme),
        items=[AcpItemSummary.model_validate(item) for item in items],
    )
