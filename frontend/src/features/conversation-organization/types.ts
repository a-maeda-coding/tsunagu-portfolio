import type { DraftCandidate } from "@/types/api/conversation-sessions";

// 整理候補の分類(API設計10.6・12.2)。共通の DraftCandidate 型(#126)から取り出す
export type DraftCategory = DraftCandidate["category"];

// API設計10.6 PATCH /conversation-sessions/{session_id}/draft のResponse。
// UI-013だけが使うため、この機能の中に置く
export type DraftUpdateResponse = {
  draft_candidates: DraftCandidate[];
  current_stage: "review";
};
