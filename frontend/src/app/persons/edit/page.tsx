import type { Metadata } from "next";

import { PersonEdit } from "@/features/persons/components/PersonEdit";

export const metadata: Metadata = {
  title: "お話しする方のプロフィール編集",
};

// UI-004 本人プロフィール編集(画面設計6.4。編集モード)
export default function PersonEditPage() {
  return <PersonEdit />;
}
