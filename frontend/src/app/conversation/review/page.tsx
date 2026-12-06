import type { Metadata } from "next";

import { ReviewScreen } from "@/features/conversation-organization/components/ReviewScreen";

export const metadata: Metadata = {
  title: "AI整理結果の確認",
};

// UI-013 AI整理結果の確認・修正(画面設計6.13)
export default function ReviewPage() {
  return <ReviewScreen />;
}
