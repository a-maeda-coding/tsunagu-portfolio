import type { Metadata } from "next";

import { RecordList } from "@/features/conversation-records/components/RecordList";

export const metadata: Metadata = {
  title: "これまでの記録",
};

// UI-016 記録一覧(画面設計6.16)
export default function RecordsPage() {
  return <RecordList />;
}
