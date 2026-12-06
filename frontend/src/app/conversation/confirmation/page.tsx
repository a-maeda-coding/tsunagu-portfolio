import type { Metadata } from "next";

import { FinalConfirmation } from "@/features/conversation-session/components/FinalConfirmation";

export const metadata: Metadata = {
  title: "最終確認",
};

// UI-014 最終確認(画面設計6.14)
export default function ConfirmationPage() {
  return <FinalConfirmation />;
}
