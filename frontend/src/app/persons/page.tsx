import type { Metadata } from "next";

import { PersonEntry } from "@/features/persons/components/PersonEntry";

export const metadata: Metadata = {
  title: "本人の確認",
};

// ログイン後の入口(画面設計6.3)。本人の取得と行き先の振り分けはPersonEntryが行う
export default function PersonsPage() {
  return <PersonEntry />;
}
