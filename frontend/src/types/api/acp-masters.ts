// API設計8章 ACPマスタAPIの契約型

// API設計8.2: ①〜④はsubtopic(小項目)、⑤⑥はstep(STEP)
export type AcpItemType = "subtopic" | "step";

// GET /acp-themes の1テーマ分(API設計8.1)
export type AcpTheme = {
  id: number;
  code: string;
  name: string;
  sort_order: number;
};

export type AcpThemesResponse = {
  themes: AcpTheme[];
};

// GET /acp-themes/{theme_id}/items のテーマ情報(API設計8.2)
export type AcpThemeDetail = {
  id: number;
  code: string;
  name: string;
};

// GET /acp-themes/{theme_id}/items の1項目分(API設計8.2)
export type AcpItem = {
  id: number;
  code: string;
  name: string;
  item_type: AcpItemType;
  sort_order: number;
};

export type AcpThemeItemsResponse = {
  theme: AcpThemeDetail;
  items: AcpItem[];
};
