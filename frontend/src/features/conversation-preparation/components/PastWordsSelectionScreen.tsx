"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { LoadingState } from "@/components/ui/LoadingState";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { CONVERSATION_THEME_PATH } from "@/features/persons/paths";
import type { PastWord } from "@/types/api/past-words";

import { usePastWords } from "../hooks/useConversationPreparationData";
import { CONVERSATION_ITEMS_PATH, CONVERSATION_TRIGGER_PATH } from "../paths";
import { BackLink } from "./BackLink";
import { useConversationPreparation } from "./ConversationPreparationProvider";
import { PastWordsSelection } from "./PastWordsSelection";

// UI-009 過去の「大切なことば」選択の画面(画面設計6.9)。
// 候補0件の場合は本画面を表示せずUI-010へ進む。「戻る」は実際の入口のUI-007／UI-008へ
export function PastWordsSelectionScreen() {
  const { push, replace } = useRouter();
  const personId = useSelectedPerson();
  const { selection, confirmPastWord, skipPastWords } =
    useConversationPreparation();
  const themeId = selection.theme?.id ?? null;
  const hasItem = selection.item !== null;
  const { status, data, retry } = usePastWords(
    personId ?? "",
    personId !== null && hasItem ? themeId : null,
  );
  const isEmpty = status === "ready" && data.length === 0;

  // テーマ・項目が未選択(URLを直接開いた等)の場合は前の画面へ戻す
  useEffect(() => {
    if (themeId === null) {
      replace(CONVERSATION_THEME_PATH);
    } else if (!hasItem) {
      replace(CONVERSATION_ITEMS_PATH);
    }
  }, [themeId, hasItem, replace]);

  // 候補0件：UI-009を表示せずにUI-010へ進む。履歴を置き換え、
  // UI-010の「戻る」や履歴の戻るでスキップしたUI-009を表示しない(画面設計2.3)
  const alreadySkipped = selection.pastWordsStep === "skipped";
  useEffect(() => {
    if (isEmpty && hasItem) {
      if (!alreadySkipped) {
        skipPastWords();
      }
      replace(CONVERSATION_TRIGGER_PATH);
    }
  }, [isEmpty, hasItem, alreadySkipped, skipPastWords, replace]);

  function handleProceed(pastWord: PastWord | null) {
    confirmPastWord(pastWord);
    push(CONVERSATION_TRIGGER_PATH);
  }

  return (
    <PageLayout className="gap-4">
      <BackLink href={CONVERSATION_ITEMS_PATH} />
      {themeId === null || !hasItem || isEmpty ? (
        <LoadingState />
      ) : (
        <PastWordsSelection
          status={status}
          pastWords={data}
          initialSelectedId={selection.pastWord?.id ?? null}
          onProceed={handleProceed}
          onRetry={retry}
        />
      )}
    </PageLayout>
  );
}
