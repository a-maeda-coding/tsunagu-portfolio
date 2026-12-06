import type { Metadata } from "next";

import { SaveComplete } from "@/features/conversation-session/components/SaveComplete";

export const metadata: Metadata = {
  title: "保存完了",
};

// UI-015 保存完了(画面設計6.15)
export default function CompletePage() {
  return <SaveComplete />;
}
