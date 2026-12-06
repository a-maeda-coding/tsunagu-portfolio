import type { DraftCandidate } from "@/types/api/conversation-sessions";

// UI-014(最終確認)で扱う整理候補(API設計10.5・10.6)は、共通の`DraftCandidate`型を使う。
const CATEGORIES: ReadonlySet<string> = new Set([
  "person_words",
  "family_insight",
  "uncertain",
]);

function isCandidate(value: unknown): value is DraftCandidate {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.draft_id === "string" &&
    typeof candidate.text === "string" &&
    typeof candidate.category === "string" &&
    CATEGORIES.has(candidate.category) &&
    typeof candidate.include_in_record === "boolean"
  );
}

// 保存してよい形の候補だけを返す。次の場合は、保存の判断材料にならないためnullを返す。
// ・未生成(null)、または形が不正な候補を含む
// ・保存対象(include_in_record=true)に、分類の未確定(uncertain)が残っている
// 空配列は「候補0件」という正常な状態として、そのまま返す(API設計10.6・10.7)
export function parseConfirmationCandidates(
  value: unknown[] | null,
): DraftCandidate[] | null {
  if (value === null || !value.every(isCandidate)) {
    return null;
  }
  const hasUnconfirmed = value.some(
    (candidate) =>
      candidate.include_in_record && candidate.category === "uncertain",
  );
  return hasUnconfirmed ? null : value;
}
