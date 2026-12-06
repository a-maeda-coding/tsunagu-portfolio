import { apiFetch } from "@/lib/api-client";
import type { DraftCandidate } from "@/types/api/conversation-sessions";

import type { DraftUpdateResponse } from "./types";

// API設計10.6：整理候補一覧のみを途中保存し、stageはreviewのまま進めない。
// 失敗時はapiFetchが投げるApiErrorをそのまま呼び出し元へ伝える
export async function saveConversationDraft(
  token: string,
  sessionId: string,
  draftCandidates: DraftCandidate[],
): Promise<DraftUpdateResponse> {
  const { data } = await apiFetch<DraftUpdateResponse>(
    `/conversation-sessions/${encodeURIComponent(sessionId)}/draft`,
    {
      method: "PATCH",
      token,
      body: JSON.stringify({ draft_candidates: draftCandidates }),
    },
  );

  return data;
}
