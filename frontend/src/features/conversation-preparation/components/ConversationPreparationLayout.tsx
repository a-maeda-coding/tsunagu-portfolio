"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { RECORDS_PATH } from "@/features/conversation-records/paths";
import { CONVERSATION_COMPLETE_PATH } from "@/features/conversation-session/paths";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { buildEntryPath } from "@/features/persons/entry-return";
import { HOME_PATH } from "@/features/persons/paths";

import { ConversationPreparationProvider } from "./ConversationPreparationProvider";

// /conversation/ 配下(UI-006〜、#69のUI-010以降を含む)で、選択内容を画面間で共有する。
// 選択内容は本人ごとに持ち、本人が変わったらProviderを作り直して引き継がない
export function ConversationPreparationLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { replace } = useRouter();
  const pathname = usePathname();
  const { status } = useAuth();
  const personId = useSelectedPerson();

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    // 本人が未選択では会話を始められないため、本人ホームへ戻す。
    // ただし保存完了(UI-015)は、再読み込み・直接表示で成功結果を確認できないとき、
    // 保存完了を表示せず記録一覧へ案内する(画面設計6.15)。選択が失われているため、
    // 入口で本人を復元してから記録一覧へ戻す
    if (status === "signedIn" && personId === null) {
      replace(
        pathname === CONVERSATION_COMPLETE_PATH
          ? buildEntryPath(RECORDS_PATH)
          : HOME_PATH,
      );
    }
  }, [status, personId, pathname, replace]);

  if (status !== "signedIn" || personId === null) {
    return (
      <PageLayout>
        <LoadingState />
      </PageLayout>
    );
  }

  return (
    <ConversationPreparationProvider key={personId}>
      {children}
    </ConversationPreparationProvider>
  );
}
