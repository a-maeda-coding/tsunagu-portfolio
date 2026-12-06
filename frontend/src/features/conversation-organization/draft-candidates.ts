import type { DraftCandidate } from "@/types/api/conversation-sessions";

import type { DraftCategory } from "./types";

// 画面設計5.1・6.13：整理候補1件あたりの最大文字数
export const MAX_CANDIDATE_TEXT_LENGTH = 300;

// 分類の利用者向け表示名(画面設計1.4・6.13)。内部の分類名は変更しない
export const CATEGORY_LABELS: Record<DraftCategory, string> = {
  person_words: "大切なことば",
  family_insight: "あなたの気づき",
  uncertain: "判断できない・曖昧",
};

export const DRAFT_CATEGORIES: DraftCategory[] = [
  "person_words",
  "family_insight",
  "uncertain",
];

function isDraftCategory(value: unknown): value is DraftCategory {
  return (
    typeof value === "string" && (DRAFT_CATEGORIES as string[]).includes(value)
  );
}

function isDraftCandidate(value: unknown): value is DraftCandidate {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.draft_id === "string" &&
    typeof candidate.text === "string" &&
    isDraftCategory(candidate.category) &&
    typeof candidate.include_in_record === "boolean"
  );
}

/**
 * 途中会話取得API(10.2)のdraft_candidatesを、画面で扱える候補一覧として取り出す。
 *
 * AI整理前(null)や想定外の形式の場合はnullを返し、画面側でErrorとして扱う。
 * 不正な候補だけを除いて部分的に表示することはしない。
 */
export function parseDraftCandidates(value: unknown): DraftCandidate[] | null {
  if (!Array.isArray(value) || !value.every(isDraftCandidate)) {
    return null;
  }
  return value.map((candidate) => ({
    draft_id: candidate.draft_id,
    text: candidate.text,
    category: candidate.category,
    include_in_record: candidate.include_in_record,
  }));
}

/**
 * 「AI整理にない内容を追加」で追加する候補(画面設計6.13・API設計10.6)。
 * draft_idはFrontendがUUIDで生成し、uncertain・保存しない状態から始める。
 */
export function createManualCandidate(): DraftCandidate {
  return {
    draft_id: crypto.randomUUID(),
    text: "",
    category: "uncertain",
    include_in_record: false,
  };
}

/** 候補textの検証(画面設計5.1)。保存対象かどうかにかかわらず全候補に適用する */
export function validateCandidateText(text: string): string | null {
  if (text.trim() === "") {
    return "内容を入力してください。";
  }
  if (text.length > MAX_CANDIDATE_TEXT_LENGTH) {
    return `${MAX_CANDIDATE_TEXT_LENGTH}文字以内で入力してください。`;
  }
  return null;
}

/** textが空欄(空文字・空白のみ)の候補か */
export function isBlankCandidate(candidate: DraftCandidate): boolean {
  return candidate.text.trim() === "";
}

/**
 * 「追加を取り消す」で画面から除ける候補か。
 * この画面で追加し、まだ一度もdraft保存へ送っていない空欄の候補だけを対象とする。
 * AI生成候補・保存済み候補は取り消さず、従来どおり「記録に残す」を外して扱う(画面設計6.13)
 */
export function isCancelableCandidate(
  candidate: DraftCandidate,
  submittedDraftIds: ReadonlySet<string>,
): boolean {
  return (
    !submittedDraftIds.has(candidate.draft_id) && isBlankCandidate(candidate)
  );
}

/** textの検証に失敗した候補を、draft_idごとのエラー文言で返す */
export function findTextErrors(
  candidates: DraftCandidate[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const candidate of candidates) {
    const error = validateCandidateText(candidate.text);
    if (error) {
      errors[candidate.draft_id] = error;
    }
  }
  return errors;
}

/** draft保存(10.6)を実行できるか。text不正の候補があれば保存しない */
export function canSaveDraft(candidates: DraftCandidate[]): boolean {
  return Object.keys(findTextErrors(candidates)).length === 0;
}

/**
 * 最終確認へ進めない候補(uncertainのまま保存対象)のdraft_idを返す。
 * 途中保存では許容するが、review → confirmationでは進めない(API設計10.3・10.6)。
 */
export function findUnresolvedCandidates(
  candidates: DraftCandidate[],
): string[] {
  return candidates
    .filter(
      (candidate) =>
        candidate.category === "uncertain" && candidate.include_in_record,
    )
    .map((candidate) => candidate.draft_id);
}
