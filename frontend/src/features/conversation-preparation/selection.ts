import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";
import type { PastWord } from "@/types/api/past-words";

// 会話開始前の選択(UI-006〜UI-009)の状態。
// Frontendの現在フローとして保持し、Backend・DB・永続ストレージへは保存しない(画面設計2.3)

// UI-009を実際に表示したか、候補0件でスキップしたか。UI-010の戻り先の判断に使う
export type PastWordsStep = "shown" | "skipped";

export type SelectionState = {
  theme: AcpTheme | null;
  item: AcpItem | null;
  // 選択しない場合はnull(selected_past_record_id = null)
  pastWord: PastWord | null;
  // UI-009の扱いが確定するまではnull
  pastWordsStep: PastWordsStep | null;
};

export type SelectionAction =
  | { type: "selectTheme"; theme: AcpTheme }
  | { type: "selectItem"; item: AcpItem }
  | { type: "confirmPastWord"; pastWord: PastWord | null }
  | { type: "skipPastWords" }
  | { type: "reset" };

export const initialSelectionState: SelectionState = {
  theme: null,
  item: null,
  pastWord: null,
  pastWordsStep: null,
};

export function selectionReducer(
  state: SelectionState,
  action: SelectionAction,
): SelectionState {
  switch (action.type) {
    case "selectTheme":
      // 戻って同じテーマを選んだだけなら、後続の選択を保持してよい
      if (state.theme?.id === action.theme.id) {
        return { ...state, theme: action.theme };
      }
      // テーマ変更：以前の項目・過去のことばを引き継がない(画面設計2.3)
      return { ...initialSelectionState, theme: action.theme };

    case "selectItem":
      if (state.theme === null) {
        return state;
      }
      if (state.item?.id === action.item.id) {
        return { ...state, item: action.item };
      }
      // 小項目／STEP変更：以前の過去のことばを引き継がない(画面設計2.3)
      return {
        ...state,
        item: action.item,
        pastWord: null,
        pastWordsStep: null,
      };

    case "confirmPastWord":
      if (state.item === null) {
        return state;
      }
      // UI-009を表示し、1件選択または「選択しない」で進んだ
      return { ...state, pastWord: action.pastWord, pastWordsStep: "shown" };

    case "skipPastWords":
      if (state.item === null) {
        return state;
      }
      // 候補0件のためUI-009を表示せずに進んだ
      return { ...state, pastWord: null, pastWordsStep: "skipped" };

    case "reset":
      return initialSelectionState;
  }
}

// UI-007(小項目)とUI-008(STEP)の分岐は、テーマ番号ではなく
// APIが返すitem_typeで判断する(画面設計6.6・API設計8.2)
export function isStepItems(items: readonly AcpItem[]): boolean {
  return items.length > 0 && items.every((item) => item.item_type === "step");
}

// UI-010(きっかけ入力)へ進める状態か
export function isReadyForTrigger(state: SelectionState): boolean {
  return (
    state.theme !== null && state.item !== null && state.pastWordsStep !== null
  );
}

// UI-010の「戻る」の遷移先(画面設計2.3・6.10)。
// UI-009を表示した経路ならUI-009へ、スキップした経路なら直前のUI-007／UI-008へ戻る
export type TriggerBackTarget = "pastWords" | "items";

export function getTriggerBackTarget(state: SelectionState): TriggerBackTarget {
  return state.pastWordsStep === "shown" ? "pastWords" : "items";
}

// 会話提案API(POST /persons/{person_id}/conversation-sessions)へ引き継ぐ選択内容。
// triggerはUI-010で入力するため含めない(API設計10.1)
export type ProposalSelection = {
  selected_item_id: number;
  selected_past_record_id: string | null;
};

export function toProposalSelection(
  state: SelectionState,
): ProposalSelection | null {
  if (!isReadyForTrigger(state) || state.item === null) {
    return null;
  }
  return {
    selected_item_id: state.item.id,
    selected_past_record_id: state.pastWord?.id ?? null,
  };
}
