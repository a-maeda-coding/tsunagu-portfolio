import type { Metadata } from "next";

import { PastWordsSelectionScreen } from "@/features/conversation-preparation/components/PastWordsSelectionScreen";

export const metadata: Metadata = {
  title: "以前の「大切なことば」",
};

// UI-009 過去の「大切なことば」選択(画面設計6.9)
export default function ConversationPastWordsPage() {
  return <PastWordsSelectionScreen />;
}
