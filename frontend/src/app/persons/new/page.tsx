import type { Metadata } from "next";

import { PersonRegister } from "@/features/persons/components/PersonRegister";

export const metadata: Metadata = {
  title: "お話しする方の登録",
};

// UI-004 本人プロフィール登録(画面設計6.4)
export default function PersonNewPage() {
  return <PersonRegister />;
}
