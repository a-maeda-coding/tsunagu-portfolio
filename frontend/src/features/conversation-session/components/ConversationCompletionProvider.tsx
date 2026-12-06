"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type ConversationCompletionContextValue = {
  // UI-014で正式保存(complete)が成功した直後の記録ID。なければnull
  completedRecordId: string | null;
  markCompleted: (recordId: string) => void;
  clearCompleted: () => void;
};

const ConversationCompletionContext =
  createContext<ConversationCompletionContextValue | null>(null);

// UI-014の正式保存の成功結果を、UI-015へ一時的に引き渡す(画面設計6.15、Discussion #125)。
// React標準のstateだけで保持し、永続ストレージ・URLには残さない。
// /conversation配下のレイアウト内に置くため、会話の画面を離れる・本人が変わると
// 引き継がれず、再読み込みや直接アクセスでも結果は残らない
export function ConversationCompletionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [completedRecordId, setCompletedRecordId] = useState<string | null>(
    null,
  );

  const markCompleted = useCallback(
    (recordId: string) => setCompletedRecordId(recordId),
    [],
  );
  const clearCompleted = useCallback(() => setCompletedRecordId(null), []);

  const value = useMemo(
    () => ({ completedRecordId, markCompleted, clearCompleted }),
    [completedRecordId, markCompleted, clearCompleted],
  );

  return (
    <ConversationCompletionContext.Provider value={value}>
      {children}
    </ConversationCompletionContext.Provider>
  );
}

export function useConversationCompletion(): ConversationCompletionContextValue {
  const context = useContext(ConversationCompletionContext);
  if (!context) {
    throw new Error(
      "useConversationCompletion must be used within ConversationCompletionProvider.",
    );
  }
  return context;
}
