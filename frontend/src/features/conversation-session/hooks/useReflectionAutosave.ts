"use client";

import { useCallback } from "react";

import { saveConversationReflection } from "../api";
import { useSessionAutosave } from "./useSessionAutosave";

// 画面設計5.1：振り返り原文の最大文字数
const MAX_NOTE_LENGTH = 800;

function validateNote(value: string): Error | null {
  return Array.from(value).length > MAX_NOTE_LENGTH
    ? new Error("CONVERSATION_NOTE_TOO_LONG")
    : null;
}

function isSameNote(a: string, b: string): boolean {
  return a === b;
}

// UI-012の振り返り原文の自動保存。保存の直列化・停止・離脱時の警告は
// 共通のuseSessionAutosaveが行い、ここではAI整理中の一時停止と原文競合を扱う
export function useReflectionAutosave(
  sessionId: string,
  initialNote: string | null,
  getIdToken: () => Promise<string>,
) {
  const autosave = useSessionAutosave<string, "noteChanged">({
    kind: "reflection",
    sessionId,
    initialValue: initialNote ?? "",
    getIdToken,
    save: saveConversationReflection,
    isEqual: isSameNote,
    validate: validateNote,
    invalidMarksError: true,
  });
  const { block, pause, resume, isPaused, isActive, waitForPendingSaves } =
    autosave;

  // 別タブとの原文競合を検知したら、古い原文の保存を禁止する。
  const blockNoteConflict = useCallback(() => {
    block("noteChanged", new Error("CONVERSATION_NOTE_CHANGED"));
  }, [block]);
  const blockPlanRestriction = useCallback(
    (error: Error) => block("planRestricted", error),
    [block],
  );

  // AI整理中は新しい自動保存を開始せず、実行中のPATCHの完了を待つ。
  const beginOrganizing = useCallback(async () => {
    if (isPaused() || !isActive()) {
      return false;
    }
    pause();
    await waitForPendingSaves();
    if (!isActive()) {
      resume();
      return false;
    }
    return true;
  }, [isPaused, isActive, pause, resume, waitForPendingSaves]);

  return {
    note: autosave.value,
    updateNote: autosave.update as (value: string) => void,
    flush: autosave.flush,
    saveStatus: autosave.saveStatus,
    hasUnsavedChanges: autosave.hasUnsavedChanges,
    blockedReason: autosave.blockedReason,
    discard: autosave.discard,
    beginOrganizing,
    // AI整理に失敗した場合など、編集を続けられる状態へ戻す。
    endOrganizing: resume,
    // AI整理成功後はreflectionへの自動保存を再開しない。
    completeOrganizing: autosave.complete,
    // 保存中のPATCHが完了したあと、最新の入力原文を取得する。
    getLatestNote: autosave.getLatestValue,
    blockNoteConflict,
    blockPlanRestriction,
  };
}
