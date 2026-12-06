"use client";

import { useCallback, useState } from "react";

import { useSessionAutosave } from "@/features/conversation-session/hooks/useSessionAutosave";
import type { DraftCandidate } from "@/types/api/conversation-sessions";

import { saveConversationDraft } from "../api";
import { canSaveDraft } from "../draft-candidates";

/** draft保存条件(全候補のtext)を満たさない場合に、flushが投げるエラー */
export class DraftValidationError extends Error {
  constructor() {
    super("DRAFT_CANDIDATES_INVALID");
    this.name = "DraftValidationError";
  }
}

function validateCandidates(candidates: DraftCandidate[]): Error | null {
  // 画面設計5.1：不正な候補・空欄候補をBackendへ送信しない
  return canSaveDraft(candidates) ? null : new DraftValidationError();
}

function isSameCandidates(a: DraftCandidate[], b: DraftCandidate[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * UI-013の整理候補を途中保存する(API設計10.6・画面設計6.13)。
 *
 * 保存の直列化・1000ms後の自動保存・404／409での停止・離脱時の警告は、
 * session featureの共通処理(useSessionAutosave)を使う(directory-structure 5.3
 * 「候補編集側はsession featureの共通保存処理を利用し、autosaveを複製しない」)。
 * ここでは候補の検証と比較だけを指定する。
 */
export function useDraftAutosave(
  sessionId: string,
  initialCandidates: DraftCandidate[],
  getIdToken: () => Promise<string>,
) {
  // 取得済み(AI生成・保存済み)の候補と、一度でもdraft保存へ送った候補のdraft_id。
  // 送信の成否にかかわらず、Backendに保存された可能性がある候補は取り消し対象にしない
  const [submittedDraftIds, setSubmittedDraftIds] = useState<
    ReadonlySet<string>
  >(() => new Set(initialCandidates.map((candidate) => candidate.draft_id)));
  const save = useCallback(
    (token: string, id: string, candidates: DraftCandidate[]) => {
      setSubmittedDraftIds((current) => {
        const next = new Set(current);
        for (const candidate of candidates) {
          next.add(candidate.draft_id);
        }
        return next.size === current.size ? current : next;
      });
      return saveConversationDraft(token, id, candidates);
    },
    [],
  );
  const autosave = useSessionAutosave<DraftCandidate[]>({
    kind: "draft",
    sessionId,
    initialValue: initialCandidates,
    getIdToken,
    save,
    isEqual: isSameCandidates,
    validate: validateCandidates,
  });
  const { block } = autosave;
  const blockPlanRestriction = useCallback(
    (error: Error) => block("planRestricted", error),
    [block],
  );

  return {
    candidates: autosave.value,
    updateCandidates: autosave.update as (
      update: (current: DraftCandidate[]) => DraftCandidate[],
    ) => void,
    flush: autosave.flush,
    saveStatus: autosave.saveStatus,
    hasUnsavedChanges: autosave.hasUnsavedChanges,
    blockedReason: autosave.blockedReason,
    discard: autosave.discard,
    blockPlanRestriction,
    submittedDraftIds,
  };
}
