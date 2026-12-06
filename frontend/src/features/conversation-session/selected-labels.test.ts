import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAcpThemeItems,
  getAcpThemes,
} from "@/features/conversation-preparation";

import { findSelectedLabels } from "./selected-labels";

vi.mock("@/features/conversation-preparation", () => ({
  getAcpThemes: vi.fn(),
  getAcpThemeItems: vi.fn(),
}));

const themesMock = vi.mocked(getAcpThemes);
const itemsMock = vi.mocked(getAcpThemeItems);

function group(themeId: number, themeName: string, items: [number, string][]) {
  return {
    theme: { id: themeId, code: `t${themeId}`, name: themeName },
    items: items.map(([id, name], index) => ({
      id,
      code: `i${id}`,
      name,
      item_type: "subtopic" as const,
      sort_order: index + 1,
    })),
  };
}

beforeEach(() => {
  themesMock.mockReset();
  itemsMock.mockReset();
  themesMock.mockResolvedValue({
    themes: [
      { id: 1, code: "t1", name: "テーマA", sort_order: 1 },
      { id: 2, code: "t2", name: "テーマB", sort_order: 2 },
    ],
  });
  itemsMock.mockImplementation(async (themeId) =>
    themeId === 1
      ? group(1, "テーマA", [[10, "項目A1"]])
      : group(2, "テーマB", [
          [20, "項目B1"],
          [21, "項目B2"],
        ]),
  );
});

describe("findSelectedLabels", () => {
  it("項目IDに一致する小項目と、その属するテーマの名前を返す", async () => {
    expect(await findSelectedLabels(21, "test-token")).toEqual({
      theme: "テーマB",
      item: "項目B2",
    });
  });

  it("Tokenを付けて、テーマ一覧と、全テーマの項目一覧を取得する", async () => {
    await findSelectedLabels(10, "test-token");

    expect(themesMock).toHaveBeenCalledWith("test-token");
    expect(itemsMock).toHaveBeenCalledWith(1, "test-token");
    expect(itemsMock).toHaveBeenCalledWith(2, "test-token");
  });

  it("どのテーマにも項目がなければ、推測せずエラーにする", async () => {
    await expect(findSelectedLabels(999, "test-token")).rejects.toThrow(
      "SELECTED_ITEM_NOT_FOUND",
    );
  });

  it("マスタの取得に失敗したら、そのエラーを呼び出し元へ返す", async () => {
    themesMock.mockRejectedValue(new Error("network"));

    await expect(findSelectedLabels(10, "test-token")).rejects.toThrow(
      "network",
    );
  });
});
