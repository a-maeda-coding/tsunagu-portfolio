import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  useAcpThemeItems,
  useAcpThemes,
  usePastWords,
} from "./useConversationPreparationData";

const TOKEN = "dummy-token-for-test";
const PERSON_ID = "550e8400-e29b-41d4-a716-446655440000";

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => ({
    status: "signedIn",
    getIdToken: () => Promise.resolve(TOKEN),
  }),
}));

const apiMock = vi.hoisted(() => ({
  getAcpThemes: vi.fn(),
  getAcpThemeItems: vi.fn(),
  getPastWords: vi.fn(),
}));

vi.mock("../api", () => apiMock);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useAcpThemes", () => {
  it("テーマ一覧を返す", async () => {
    const themes = [{ id: 1, code: "theme_1", name: "テーマ", sort_order: 1 }];
    apiMock.getAcpThemes.mockResolvedValue({ themes });

    const { result } = renderHook(() => useAcpThemes());

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toEqual(themes);
    expect(apiMock.getAcpThemes).toHaveBeenCalledWith(TOKEN);
  });
});

describe("useAcpThemeItems", () => {
  it("選択したテーマの項目を返す", async () => {
    const items = [
      {
        id: 1,
        code: "theme_1_item_1",
        name: "項目",
        item_type: "subtopic",
        sort_order: 1,
      },
    ];
    apiMock.getAcpThemeItems.mockResolvedValue({
      theme: { id: 1, code: "theme_1", name: "テーマ" },
      items,
    });

    const { result } = renderHook(() => useAcpThemeItems(1));

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toEqual(items);
    expect(apiMock.getAcpThemeItems).toHaveBeenCalledWith(1, TOKEN);
  });

  it("テーマ未選択なら読み込まない", () => {
    const { result } = renderHook(() => useAcpThemeItems(null));

    expect(result.current.status).toBe("loading");
    expect(result.current.data).toEqual([]);
    expect(apiMock.getAcpThemeItems).not.toHaveBeenCalled();
  });
});

describe("usePastWords", () => {
  it("本人・テーマの過去のことば候補を返す", async () => {
    const pastWords = [
      {
        id: "11111111-1111-1111-1111-111111111111",
        text: "架空のことば",
        recorded_at: "2026-09-17T10:00:00+09:00",
      },
    ];
    apiMock.getPastWords.mockResolvedValue({ past_words: pastWords });

    const { result } = renderHook(() => usePastWords(PERSON_ID, 4));

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toEqual(pastWords);
    expect(apiMock.getPastWords).toHaveBeenCalledWith(PERSON_ID, 4, TOKEN);
  });

  it("候補0件なら空配列を返す", async () => {
    apiMock.getPastWords.mockResolvedValue({ past_words: [] });

    const { result } = renderHook(() => usePastWords(PERSON_ID, 4));

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toEqual([]);
  });

  it("テーマ未選択なら読み込まない", () => {
    renderHook(() => usePastWords(PERSON_ID, null));

    expect(apiMock.getPastWords).not.toHaveBeenCalled();
  });
});
