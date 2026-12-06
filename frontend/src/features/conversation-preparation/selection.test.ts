import { describe, expect, it } from "vitest";

import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";
import type { PastWord } from "@/types/api/past-words";

import {
  getTriggerBackTarget,
  initialSelectionState,
  isReadyForTrigger,
  isStepItems,
  selectionReducer,
  toProposalSelection,
  type SelectionState,
} from "./selection";

const THEME_1: AcpTheme = {
  id: 1,
  code: "theme_1",
  name: "大切にしていること・自分らしさ",
  sort_order: 1,
};
const THEME_5: AcpTheme = {
  id: 5,
  code: "theme_5",
  name: "重い病気になったときに大切にしたいこと",
  sort_order: 5,
};
const ITEM_1: AcpItem = {
  id: 1,
  code: "theme_1_item_1",
  name: "大切にしている時間や過ごし方",
  item_type: "subtopic",
  sort_order: 1,
};
const ITEM_2: AcpItem = {
  id: 2,
  code: "theme_1_item_2",
  name: "大切な人とのつながり",
  item_type: "subtopic",
  sort_order: 2,
};
const STEP_1: AcpItem = {
  id: 16,
  code: "theme_5_step_1",
  name: "「もしものとき」について考えた経験",
  item_type: "step",
  sort_order: 1,
};
const PAST_WORD: PastWord = {
  id: "11111111-1111-1111-1111-111111111111",
  text: "架空の大切なことば",
  recorded_at: "2026-09-17T10:00:00+09:00",
};

// テーマ①・小項目1・過去のことば1件を選んだ状態
function completedState(): SelectionState {
  let state = selectionReducer(initialSelectionState, {
    type: "selectTheme",
    theme: THEME_1,
  });
  state = selectionReducer(state, { type: "selectItem", item: ITEM_1 });
  return selectionReducer(state, {
    type: "confirmPastWord",
    pastWord: PAST_WORD,
  });
}

describe("selectionReducer", () => {
  it("テーマを選択する", () => {
    const state = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_1,
    });

    expect(state).toEqual({ ...initialSelectionState, theme: THEME_1 });
  });

  it("別のテーマへ変更すると、項目・過去のことば・経路を引き継がない", () => {
    const state = selectionReducer(completedState(), {
      type: "selectTheme",
      theme: THEME_5,
    });

    expect(state).toEqual({ ...initialSelectionState, theme: THEME_5 });
  });

  it("戻って同じテーマを選んだだけなら、後続の選択を保持する", () => {
    const before = completedState();

    const state = selectionReducer(before, {
      type: "selectTheme",
      theme: THEME_1,
    });

    expect(state).toEqual(before);
  });

  it("別の小項目へ変更すると、過去のことばと経路を引き継がない", () => {
    const state = selectionReducer(completedState(), {
      type: "selectItem",
      item: ITEM_2,
    });

    expect(state).toEqual({
      theme: THEME_1,
      item: ITEM_2,
      pastWord: null,
      pastWordsStep: null,
    });
  });

  it("戻って同じ小項目を選んだだけなら、過去のことばを保持する", () => {
    const before = completedState();

    const state = selectionReducer(before, {
      type: "selectItem",
      item: ITEM_1,
    });

    expect(state).toEqual(before);
  });

  it("テーマ未選択では項目を選択できない", () => {
    const state = selectionReducer(initialSelectionState, {
      type: "selectItem",
      item: ITEM_1,
    });

    expect(state).toEqual(initialSelectionState);
  });

  it("UI-009で過去のことばを選択して進む", () => {
    const state = completedState();

    expect(state.pastWord).toEqual(PAST_WORD);
    expect(state.pastWordsStep).toBe("shown");
  });

  it("UI-009で「選択しない」を選んで進む", () => {
    let state = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_1,
    });
    state = selectionReducer(state, { type: "selectItem", item: ITEM_1 });

    state = selectionReducer(state, {
      type: "confirmPastWord",
      pastWord: null,
    });

    expect(state.pastWord).toBeNull();
    expect(state.pastWordsStep).toBe("shown");
  });

  it("候補0件でUI-009をスキップする", () => {
    let state = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_5,
    });
    state = selectionReducer(state, { type: "selectItem", item: STEP_1 });

    state = selectionReducer(state, { type: "skipPastWords" });

    expect(state.pastWord).toBeNull();
    expect(state.pastWordsStep).toBe("skipped");
  });

  it("項目未選択では過去のことばを確定できない", () => {
    const themeOnly = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_1,
    });

    expect(
      selectionReducer(themeOnly, {
        type: "confirmPastWord",
        pastWord: PAST_WORD,
      }),
    ).toEqual(themeOnly);
    expect(selectionReducer(themeOnly, { type: "skipPastWords" })).toEqual(
      themeOnly,
    );
  });

  it("resetですべての選択を消す", () => {
    const state = selectionReducer(completedState(), { type: "reset" });

    expect(state).toEqual(initialSelectionState);
  });
});

describe("isStepItems", () => {
  it("STEPの一覧ならtrue", () => {
    expect(isStepItems([STEP_1])).toBe(true);
  });

  it("小項目の一覧ならfalse", () => {
    expect(isStepItems([ITEM_1, ITEM_2])).toBe(false);
  });

  it("空の一覧ならfalse", () => {
    expect(isStepItems([])).toBe(false);
  });
});

describe("isReadyForTrigger", () => {
  it("テーマ・項目・UI-009の扱いがそろえばtrue", () => {
    expect(isReadyForTrigger(completedState())).toBe(true);
  });

  it("UI-009の扱いが未確定ならfalse", () => {
    let state = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_1,
    });
    state = selectionReducer(state, { type: "selectItem", item: ITEM_1 });

    expect(isReadyForTrigger(state)).toBe(false);
  });
});

describe("getTriggerBackTarget", () => {
  it("UI-009を表示した経路ならUI-009へ戻る", () => {
    expect(getTriggerBackTarget(completedState())).toBe("pastWords");
  });

  it("UI-009をスキップした経路なら、表示していないUI-009ではなく項目選択へ戻る", () => {
    let state = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_5,
    });
    state = selectionReducer(state, { type: "selectItem", item: STEP_1 });
    state = selectionReducer(state, { type: "skipPastWords" });

    expect(getTriggerBackTarget(state)).toBe("items");
  });
});

describe("toProposalSelection", () => {
  it("会話提案APIへ引き継ぐ選択内容を返す", () => {
    expect(toProposalSelection(completedState())).toEqual({
      selected_item_id: ITEM_1.id,
      selected_past_record_id: PAST_WORD.id,
    });
  });

  it("過去のことばを選ばなかった場合はnullを渡す", () => {
    let state = selectionReducer(initialSelectionState, {
      type: "selectTheme",
      theme: THEME_1,
    });
    state = selectionReducer(state, { type: "selectItem", item: ITEM_1 });
    state = selectionReducer(state, { type: "skipPastWords" });

    expect(toProposalSelection(state)).toEqual({
      selected_item_id: ITEM_1.id,
      selected_past_record_id: null,
    });
  });

  it("選択が完了していなければnull", () => {
    expect(toProposalSelection(initialSelectionState)).toBeNull();
  });
});
