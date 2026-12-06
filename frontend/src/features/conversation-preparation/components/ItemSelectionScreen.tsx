"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { LoadingState } from "@/components/ui/LoadingState";
import { CONVERSATION_THEME_PATH } from "@/features/persons/paths";
import type { AcpItem } from "@/types/api/acp-masters";

import { useAcpThemeItems } from "../hooks/useConversationPreparationData";
import { CONVERSATION_PAST_WORDS_PATH } from "../paths";
import { BackLink } from "./BackLink";
import { useConversationPreparation } from "./ConversationPreparationProvider";
import { ItemSelection } from "./ItemSelection";

// UI-007 小項目選択・UI-008 STEP選択の画面(画面設計6.7・6.8)。「戻る」はUI-006へ
export function ItemSelectionScreen() {
  const { push, replace } = useRouter();
  const { selection, selectItem } = useConversationPreparation();
  const themeId = selection.theme?.id ?? null;
  const { status, data, retry } = useAcpThemeItems(themeId);

  // テーマ未選択(URLを直接開いた等)の場合はテーマ選択へ戻す
  useEffect(() => {
    if (themeId === null) {
      replace(CONVERSATION_THEME_PATH);
    }
  }, [themeId, replace]);

  // 過去のことば候補の有無はUI-009の画面で取得し、0件ならUI-010へスキップする
  function handleSelect(item: AcpItem) {
    selectItem(item);
    push(CONVERSATION_PAST_WORDS_PATH);
  }

  return (
    <PageLayout className="gap-4">
      <BackLink href={CONVERSATION_THEME_PATH} />
      {themeId === null ? (
        <LoadingState />
      ) : (
        <ItemSelection
          status={status}
          items={data}
          selectedItemId={selection.item?.id ?? null}
          onSelect={handleSelect}
          onRetry={retry}
        />
      )}
    </PageLayout>
  );
}
