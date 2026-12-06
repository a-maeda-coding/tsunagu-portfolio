import type { Metadata } from "next";

import { TriggerForm } from "@/features/conversation-proposal/TriggerForm";

export const metadata: Metadata = {
  title: "今回のきっかけ",
};

// UI-010 今回のきっかけ入力(画面設計6.10)
export default function TriggerPage() {
  return <TriggerForm />;
}
