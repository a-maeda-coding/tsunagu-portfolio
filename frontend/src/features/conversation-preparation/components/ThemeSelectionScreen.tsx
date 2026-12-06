"use client";

import { useRouter } from "next/navigation";

import { PageLayout } from "@/components/layout/PageLayout";
import { HOME_PATH } from "@/features/persons/paths";
import type { AcpTheme } from "@/types/api/acp-masters";

import { useAcpThemes } from "../hooks/useConversationPreparationData";
import { CONVERSATION_ITEMS_PATH } from "../paths";
import { BackLink } from "./BackLink";
import { useConversationPreparation } from "./ConversationPreparationProvider";
import { ThemeSelection } from "./ThemeSelection";

// UI-006 テーマ選択の画面(画面設計6.6)。「戻る」はUI-005 本人ホームへ
export function ThemeSelectionScreen() {
  const { push } = useRouter();
  const { selection, selectTheme } = useConversationPreparation();
  const { status, data, retry } = useAcpThemes();

  function handleSelect(theme: AcpTheme) {
    selectTheme(theme);
    push(CONVERSATION_ITEMS_PATH);
  }

  return (
    <PageLayout className="gap-4">
      <BackLink href={HOME_PATH} />
      <ThemeSelection
        status={status}
        themes={data}
        selectedThemeId={selection.theme?.id ?? null}
        onSelect={handleSelect}
        onRetry={retry}
      />
    </PageLayout>
  );
}
