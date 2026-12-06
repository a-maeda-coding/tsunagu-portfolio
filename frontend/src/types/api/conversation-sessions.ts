// 途中会話の現在段階(API設計10章)
export type ConversationStage =
  "proposal" | "reflection" | "review" | "confirmation";

// API設計10.2 GET /persons/{person_id}/conversation-session の途中会話
export type ConversationSession = {
  id: string;
  person_id: string;
  selected_item_id: number;
  opening_phrase: string;
  follow_up_phrases: string[];
  conversation_note: string | null;
  draft_candidates: DraftCandidate[] | null;
  current_stage: ConversationStage;
  created_at: string;
  updated_at: string;
};

// 途中会話がなければsessionはnull(エラーではない)
export type ConversationSessionResponse = {
  session: ConversationSession | null;
};

export type RecordingAccess =
  "allowed" | "select_free_person" | "family_plan_required";

// UI-005向け。途中会話の本文を含めず、存在と利用可否だけを返す。
export type ConversationSessionSummary = {
  has_session: boolean;
  session_id: string | null;
  current_stage: ConversationStage | null;
  updated_at: string | null;
  recording_access: RecordingAccess;
};

// POST /persons/{person_id}/conversation-sessions のRequest(API設計10.1)
export type CreateConversationSessionRequest = {
  selected_item_id: number;
  trigger: string | null;
  selected_past_record_id: string | null;
};

// POST .../conversation-sessions のResponse(API設計10.1)。
// GETのConversationSessionと違い、conversation_note・draft_candidates・
// created_at等は含まない(Backendのschemas/conversation_sessions.py
// ConversationSessionResponseと同じ形)
export type CreateConversationSessionResponse = {
  id: string;
  person_id: string;
  selected_item_id: number;
  opening_phrase: string;
  follow_up_phrases: string[];
  current_stage: ConversationStage;
};

// PATCH /conversation-sessions/{session_id}/stage のResponse(API設計10.3)
export type StageUpdateResponse = {
  id: string;
  current_stage: ConversationStage;
  updated_at: string;
};

// API設計10.4 PATCH /conversation-sessions/{session_id}/reflection
export type ReflectionUpdateResponse = {
  id: string;
  conversation_note: string | null;
  current_stage: "reflection";
};

// API設計10.5 POST /conversation-sessions/{session_id}/organize
export type OrganizeConversationRequest = {
  conversation_note: string;
};

// UI-013で使用する整理候補の共通型（API設計10.5・10.6）
export type DraftCandidate = {
  draft_id: string;
  text: string;
  category: "person_words" | "family_insight" | "uncertain";
  include_in_record: boolean;
};

// AI整理成功時のレスポンス
export type OrganizeConversationResponse = {
  draft_candidates: DraftCandidate[];
  current_stage: "review";
};
