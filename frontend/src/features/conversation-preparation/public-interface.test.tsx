import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";

// #69(UI-010)が利用するInterfaceを、このfeatureの入口から利用できることを確認する
import {
  ConversationPreparationProvider,
  getTriggerBackTarget,
  toProposalSelection,
  useConversationPreparation,
} from ".";

const THEME: AcpTheme = {
  id: 5,
  code: "theme_5",
  name: "重い病気になったときに大切にしたいこと",
  sort_order: 5,
};
const STEP: AcpItem = {
  id: 16,
  code: "theme_5_step_1",
  name: "「もしものとき」について考えた経験",
  item_type: "step",
  sort_order: 1,
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <ConversationPreparationProvider>
      {children}
    </ConversationPreparationProvider>
  );
}

describe("conversation-preparation の公開Interface", () => {
  it("選択完了後、会話提案APIへ渡す内容とUI-010の戻り先を取得でき、resetで消せる", () => {
    const { result } = renderHook(() => useConversationPreparation(), {
      wrapper,
    });

    expect(toProposalSelection(result.current.selection)).toBeNull();

    act(() => result.current.selectTheme(THEME));
    act(() => result.current.selectItem(STEP));
    act(() => result.current.skipPastWords());

    expect(toProposalSelection(result.current.selection)).toEqual({
      selected_item_id: STEP.id,
      selected_past_record_id: null,
    });
    expect(getTriggerBackTarget(result.current.selection)).toBe("items");

    // 会話の作成成功後に、UI-010(#69)側で選択内容を消す
    act(() => result.current.resetSelection());

    expect(toProposalSelection(result.current.selection)).toBeNull();
  });
});
