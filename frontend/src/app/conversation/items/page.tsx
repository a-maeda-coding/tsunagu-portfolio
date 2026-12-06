import type { Metadata } from "next";

import { ItemSelectionScreen } from "@/features/conversation-preparation/components/ItemSelectionScreen";

export const metadata: Metadata = {
  title: "話してみたいことを選ぶ",
};

// UI-007 小項目選択・UI-008 STEP選択(画面設計6.7・6.8)
export default function ConversationItemsPage() {
  return <ItemSelectionScreen />;
}
