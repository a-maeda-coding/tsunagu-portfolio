"use client";

import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";

import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";
import type { PastWord } from "@/types/api/past-words";

import {
  initialSelectionState,
  selectionReducer,
  type SelectionState,
} from "../selection";

type ConversationPreparationContextValue = {
  selection: SelectionState;
  selectTheme: (theme: AcpTheme) => void;
  selectItem: (item: AcpItem) => void;
  confirmPastWord: (pastWord: PastWord | null) => void;
  skipPastWords: () => void;
  resetSelection: () => void;
};

const ConversationPreparationContext =
  createContext<ConversationPreparationContextValue | null>(null);

// 会話開始前の選択フロー(UI-006〜UI-010)の間だけ選択内容を保持する。
// 対象本人ごとに保持するため、本人が変わる場合は呼び出し側でkey等により作り直す
export function ConversationPreparationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [selection, dispatch] = useReducer(
    selectionReducer,
    initialSelectionState,
  );

  // 操作の関数は選択内容が変わっても同じものを使い、
  // effectの依存に含めても再実行されないようにする
  const actions = useMemo(
    () => ({
      selectTheme: (theme: AcpTheme) =>
        dispatch({ type: "selectTheme", theme }),
      selectItem: (item: AcpItem) => dispatch({ type: "selectItem", item }),
      confirmPastWord: (pastWord: PastWord | null) =>
        dispatch({ type: "confirmPastWord", pastWord }),
      skipPastWords: () => dispatch({ type: "skipPastWords" }),
      resetSelection: () => dispatch({ type: "reset" }),
    }),
    [],
  );

  const value = useMemo<ConversationPreparationContextValue>(
    () => ({ selection, ...actions }),
    [selection, actions],
  );

  return (
    <ConversationPreparationContext.Provider value={value}>
      {children}
    </ConversationPreparationContext.Provider>
  );
}

export function useConversationPreparation(): ConversationPreparationContextValue {
  const context = useContext(ConversationPreparationContext);
  if (!context) {
    throw new Error(
      "useConversationPreparation must be used within ConversationPreparationProvider.",
    );
  }
  return context;
}
