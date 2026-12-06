"""ACPマスタ(テーマ・小項目／STEP)のAPI Response。

API設計8.1・8.2節に対応する。
"""

from pydantic import BaseModel, ConfigDict


class AcpThemeSummary(BaseModel):
    """GET /acp-themes の1テーマ分(API設計8.1節)。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    sort_order: int


class AcpThemesResponse(BaseModel):
    """GET /acp-themes のResponse。"""

    themes: list[AcpThemeSummary]


class AcpThemeDetail(BaseModel):
    """GET /acp-themes/{theme_id}/items のテーマ情報(API設計8.2節)。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str


class AcpItemSummary(BaseModel):
    """GET /acp-themes/{theme_id}/items の1項目分(API設計8.2節)。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    item_type: str
    sort_order: int


class AcpThemeItemsResponse(BaseModel):
    """GET /acp-themes/{theme_id}/items のResponse。"""

    theme: AcpThemeDetail
    items: list[AcpItemSummary]
