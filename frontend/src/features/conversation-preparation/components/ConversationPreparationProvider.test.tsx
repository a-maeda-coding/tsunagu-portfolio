import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";

import {
  ConversationPreparationProvider,
  useConversationPreparation,
} from "./ConversationPreparationProvider";

const THEME: AcpTheme = {
  id: 1,
  code: "theme_1",
  name: "大切にしていること・自分らしさ",
  sort_order: 1,
};
const ITEM: AcpItem = {
  id: 1,
  code: "theme_1_item_1",
  name: "大切にしている時間や過ごし方",
  item_type: "subtopic",
  sort_order: 1,
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <ConversationPreparationProvider>
      {children}
    </ConversationPreparationProvider>
  );
}

describe("ConversationPreparationProvider", () => {
  it("選択内容を画面間で共有し、resetで消せる", () => {
    const { result } = renderHook(() => useConversationPreparation(), {
      wrapper,
    });

    act(() => result.current.selectTheme(THEME));
    act(() => result.current.selectItem(ITEM));
    act(() => result.current.skipPastWords());

    expect(result.current.selection).toEqual({
      theme: THEME,
      item: ITEM,
      pastWord: null,
      pastWordsStep: "skipped",
    });

    act(() => result.current.resetSelection());

    expect(result.current.selection.theme).toBeNull();
  });

  it("Providerの外で使うとエラーになる", () => {
    expect(() => renderHook(() => useConversationPreparation())).toThrow(
      "useConversationPreparation must be used within ConversationPreparationProvider.",
    );
  });
});
