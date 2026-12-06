import { apiFetch } from "@/lib/api-client";
import type { CompleteConversationResponse } from "@/types/api/conversation-records";
import type {
  ConversationSession,
  ConversationSessionResponse,
  ConversationSessionSummary,
  ConversationStage,
  CreateConversationSessionRequest,
  CreateConversationSessionResponse,
  OrganizeConversationRequest,
  OrganizeConversationResponse,
  ReflectionUpdateResponse,
  StageUpdateResponse,
} from "@/types/api/conversation-sessions";

// API設計10.2 GET /persons/{person_id}/conversation-session：
// 本人の途中会話を取得する。途中会話がなければnullを返す
export async function fetchConversationSession(
  token: string,
  personId: string,
): Promise<ConversationSession | null> {
  const { data } = await apiFetch<ConversationSessionResponse>(
    `/persons/${encodeURIComponent(personId)}/conversation-session`,
    { token },
  );

  return data.session;
}

export async function fetchConversationSessionSummary(
  token: string,
  personId: string,
): Promise<ConversationSessionSummary> {
  const { data } = await apiFetch<ConversationSessionSummary>(
    `/persons/${encodeURIComponent(personId)}/conversation-session?view=summary`,
    { token },
  );

  return data;
}

// API設計10.8：UIで利用者の確認を得た後に途中会話を破棄する。
export async function discardConversationSession(
  token: string,
  sessionId: string,
): Promise<void> {
  await apiFetch<void>(
    `/conversation-sessions/${encodeURIComponent(sessionId)}`,
    { token, method: "DELETE" },
  );
}

// API設計10.7 POST /conversation-sessions/{session_id}/complete：
// 家族が最終確認した途中会話を、正式な会話記録として保存する。
// 保存する内容はBackendがsessionから取得するため、Request Bodyは送らない。
// 保存済みの再送でも同じ形(200)で既存の記録が返るので、結果不明のときは再実行してよい。
// 失敗時はapiFetchが投げるApiErrorをそのまま呼び出し元へ伝える
// (取消済みの409 RECORD_INVALIDATED、409 INVALID_STAGE、422、404、403、5xx等は呼び出し元で判定する)
export async function completeConversationSession(
  token: string,
  sessionId: string,
): Promise<CompleteConversationResponse> {
  const { data } = await apiFetch<CompleteConversationResponse>(
    `/conversation-sessions/${encodeURIComponent(sessionId)}/complete`,
    { token, method: "POST" },
  );

  return data;
}

// API設計10.1 POST /persons/{person_id}/conversation-sessions：
// AI会話提案を生成し、途中会話を作成する。失敗時はapiFetchが投げるApiErrorを
// そのまま呼び出し元へ伝える(429・502・503・409・500等は呼び出し元で判定する)
export async function createConversationSession(
  token: string,
  personId: string,
  request: CreateConversationSessionRequest,
): Promise<CreateConversationSessionResponse> {
  const { data } = await apiFetch<CreateConversationSessionResponse>(
    `/persons/${encodeURIComponent(personId)}/conversation-sessions`,
    {
      token,
      method: "POST",
      body: JSON.stringify(request),
    },
  );

  return data;
}

// API設計10.3 PATCH /conversation-sessions/{session_id}/stage：
// 途中会話の現在段階を更新する
export async function updateConversationSessionStage(
  token: string,
  sessionId: string,
  currentStage: ConversationStage,
): Promise<StageUpdateResponse> {
  const { data } = await apiFetch<StageUpdateResponse>(
    `/conversation-sessions/${encodeURIComponent(sessionId)}/stage`,
    {
      token,
      method: "PATCH",
      body: JSON.stringify({ current_stage: currentStage }),
    },
  );

  return data;
}

// API設計10.4：振り返り原文のみを途中保存し、stageは進めない
export async function saveConversationReflection(
  token: string,
  sessionId: string,
  conversationNote: string | null,
): Promise<ReflectionUpdateResponse> {
  const { data } = await apiFetch<ReflectionUpdateResponse>(
    `/conversation-sessions/${encodeURIComponent(sessionId)}/reflection`,
    {
      method: "PATCH",
      token,
      body: JSON.stringify({ conversation_note: conversationNote }),
    },
  );

  return data;
}

// API設計10.5：振り返り原文をAIで整理し、review段階へ進める
export async function organizeConversationSession(
  token: string,
  sessionId: string,
  request: OrganizeConversationRequest,
): Promise<OrganizeConversationResponse> {
  const { data } = await apiFetch<OrganizeConversationResponse>(
    `/conversation-sessions/${encodeURIComponent(sessionId)}/organize`,
    {
      token,
      method: "POST",
      body: JSON.stringify(request),
    },
  );

  return data;
}
