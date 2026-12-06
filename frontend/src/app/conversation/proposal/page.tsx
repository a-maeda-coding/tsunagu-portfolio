import type { Metadata } from "next";

import { ProposalView } from "@/features/conversation-proposal/ProposalView";

export const metadata: Metadata = {
  title: "AI会話提案",
};

// UI-011 AI会話提案(画面設計6.11)
export default function ProposalPage() {
  return <ProposalView />;
}
