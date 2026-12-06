import type { ReactNode } from "react";

import { ConversationPreparationLayout } from "@/features/conversation-preparation/components/ConversationPreparationLayout";
import { ConversationCompletionProvider } from "@/features/conversation-session/components/ConversationCompletionProvider";

// 会話の開始(UI-006〜)以降の画面で、選択内容を共有する(画面設計2.3)。
// 正式保存の成功結果(UI-014→UI-015)も、この配下で一時的に引き渡す
export default function ConversationLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ConversationPreparationLayout>
      <ConversationCompletionProvider>
        {children}
      </ConversationCompletionProvider>
    </ConversationPreparationLayout>
  );
}
