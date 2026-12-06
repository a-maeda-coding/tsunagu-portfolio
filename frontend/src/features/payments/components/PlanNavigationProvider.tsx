"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/features/auth/components/AuthProvider";

import { PLAN_PATH } from "../paths";

export type PlanEntry =
  | { source: "person-home" | "menu"; personId: string }
  | { source: "person-select-initial" }
  | { source: "person-select-switch"; personId: string };

type StoredEntry = { userId: string; entry: PlanEntry };

type PlanNavigationContextValue = {
  entry: PlanEntry | null;
  openPlan: (entry: PlanEntry) => void;
  clearEntry: () => void;
};

const PlanNavigationContext = createContext<PlanNavigationContextValue | null>(
  null,
);

export function PlanNavigationProvider({ children }: { children: ReactNode }) {
  const { push } = useRouter();
  const { user } = useAuth();
  const userId = user?.uid ?? null;
  const [storedEntry, setStoredEntry] = useState<StoredEntry | null>(null);

  if (storedEntry !== null && storedEntry.userId !== userId) {
    setStoredEntry(null);
  }

  const entry =
    storedEntry !== null && storedEntry.userId === userId
      ? storedEntry.entry
      : null;

  const openPlan = useCallback(
    (nextEntry: PlanEntry) => {
      if (userId === null) {
        return;
      }
      setStoredEntry({ userId, entry: nextEntry });
      push(PLAN_PATH);
    },
    [userId, push],
  );

  const clearEntry = useCallback(() => setStoredEntry(null), []);

  const value = useMemo(
    () => ({ entry, openPlan, clearEntry }),
    [entry, openPlan, clearEntry],
  );

  return (
    <PlanNavigationContext.Provider value={value}>
      {children}
    </PlanNavigationContext.Provider>
  );
}

export function usePlanNavigation(): PlanNavigationContextValue {
  const context = useContext(PlanNavigationContext);
  if (!context) {
    throw new Error(
      "usePlanNavigation must be used within PlanNavigationProvider.",
    );
  }
  return context;
}
