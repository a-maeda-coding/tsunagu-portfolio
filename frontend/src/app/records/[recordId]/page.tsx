import type { Metadata } from "next";

import { RecordDetail } from "@/features/conversation-records/components/RecordDetail";

export const metadata: Metadata = {
  title: "記録の詳細",
};

// UI-017 記録詳細(画面設計6.17)。
// Next.js 16では、pageが受け取るparamsはPromiseなので、awaitで取り出す
export default async function RecordDetailPage({
  params,
}: {
  params: Promise<{ recordId: string }>;
}) {
  const { recordId } = await params;
  return <RecordDetail recordId={recordId} />;
}
