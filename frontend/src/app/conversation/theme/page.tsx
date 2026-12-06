import type { Metadata } from "next";

import { ThemeSelectionScreen } from "@/features/conversation-preparation/components/ThemeSelectionScreen";

export const metadata: Metadata = {
  title: "テーマ選択",
};

// UI-006 テーマ選択(画面設計6.6)
export default function ConversationThemePage() {
  return <ThemeSelectionScreen />;
}
