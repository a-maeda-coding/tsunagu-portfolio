"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/features/auth/components/AuthProvider";

import { saveLastSelectedPersonId } from "../last-selected-person";

// 選択は、どの利用者のものかを一緒に持つ。利用者が変わったら無効になり、
// 別の利用者の本人を引き継がない(#62 完了条件：利用者の切り替えでデータを混在させない)
type Selection = { userId: string; personId: string };

type SelectedPersonContextValue = {
  selectedPersonId: string | null;
  selectPerson: (personId: string) => void;
  clearSelectedPerson: () => void;
};

const SelectedPersonContext = createContext<SelectedPersonContextValue | null>(
  null,
);

export function SelectedPersonProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.uid ?? null;
  const [selection, setSelection] = useState<Selection | null>(null);

  // 利用者が変わった(ログアウトを含む)ら、保持している選択そのものを破棄する(画面設計6.19)。
  // 表示だけnullにすると、同じアカウントで再ログインしたときに以前の本人が復活してしまう。
  // 描画中の自分のstate更新は、Reactが想定している書き方(effectだと一瞬古い値が見える)
  if (selection !== null && selection.userId !== userId) {
    setSelection(null);
  }

  const selectedPersonId =
    selection !== null && selection.userId === userId
      ? selection.personId
      : null;

  const selectPerson = useCallback(
    (personId: string) => {
      if (userId === null) {
        return;
      }
      setSelection({ userId, personId });
      saveLastSelectedPersonId(personId);
    },
    [userId],
  );

  // last_selected_person_idは削除しない(画面設計6.19)
  const clearSelectedPerson = useCallback(() => {
    setSelection(null);
  }, []);

  const value = useMemo(
    () => ({ selectedPersonId, selectPerson, clearSelectedPerson }),
    [selectedPersonId, selectPerson, clearSelectedPerson],
  );

  return (
    <SelectedPersonContext.Provider value={value}>
      {children}
    </SelectedPersonContext.Provider>
  );
}

function useSelectedPersonContext(): SelectedPersonContextValue {
  const context = useContext(SelectedPersonContext);
  if (!context) {
    throw new Error(
      "useSelectedPerson hooks must be used within SelectedPersonProvider.",
    );
  }
  return context;
}

// 選択中の本人ID。未選択のときはnull(#67・#69・#70など、後続の画面が読む)
export function useSelectedPerson(): string | null {
  return useSelectedPersonContext().selectedPersonId;
}

// 本人の選択・クリア(本人選択まわりの画面が使う)
export function usePersonSelection(): Pick<
  SelectedPersonContextValue,
  "selectPerson" | "clearSelectedPerson"
> {
  const { selectPerson, clearSelectedPerson } = useSelectedPersonContext();
  return { selectPerson, clearSelectedPerson };
}
