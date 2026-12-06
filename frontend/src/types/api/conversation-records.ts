// API設計11章 正式な会話記録APIの契約型

// 記録に紐づくテーマ・選択した項目(一覧・詳細で共通。API設計11.1・11.2)
export type RecordTheme = {
  id: number;
  name: string;
};

export type RecordSelectedItem = {
  id: number;
  name: string;
};

// GET /persons/{person_id}/conversation-records の1件(API設計11.1)。
// 一覧画面に必要な最小データだけを返す。
// person_wordsは「大切なことば」の文字列だけの配列(詳細とは形が異なる)
export type ConversationRecordSummary = {
  id: string;
  // タイムゾーン付きISO 8601形式の日時文字列(API設計4.4)
  created_at: string;
  theme: RecordTheme;
  selected_item: RecordSelectedItem;
  person_words: string[];
  // その会話に紐づくACP記録が1件もない(振り返り原文のみ)ときtrue。
  // 「大切なことばがない」ではなく、家族の気づきだけの記録はfalse
  has_reflection_only: boolean;
};

// 記録が0件でも200で { records: [] } が返る(エラーではない)
export type ConversationRecordListResponse = {
  records: ConversationRecordSummary[];
};

// 詳細の「大切なことば」「家族の気づき」1件(API設計11.2)。
// sort_orderは重要度ではなく、同一会話内の表示順
export type AcpRecordEntry = {
  id: string;
  text: string;
  sort_order: number;
};

// 正式保存時にAIが家族へ提示した会話提案(API設計11.2)。
// 家族が実際に本人へ質問した内容ではない
export type ConversationSuggestion = {
  opening_phrase: string;
  follow_up_phrases: string[];
};

// GET /conversation-records/{record_id} の詳細(API設計11.2)。
// 取消済みの記録は404になる
export type ConversationRecordDetail = {
  id: string;
  // どの本人の記録か。選択中の本人と一致するかの確認に使う
  person_id: string;
  created_at: string;
  theme: RecordTheme;
  selected_item: RecordSelectedItem;
  // 振り返り原文
  conversation_note: string;
  person_words: AcpRecordEntry[];
  family_insights: AcpRecordEntry[];
  conversation_suggestion: ConversationSuggestion;
};

// POST /conversation-sessions/{session_id}/complete のResponse(API設計10.7)。
// 新規に正式保存した場合(201)も、保存済みの再送(200)も、同じ形で返る
export type CompleteConversationResponse = {
  record_id: string;
  created_at: string;
};

// POST /conversation-records/{record_id}/invalidate のResponse(API設計11.3)。
// すでに取消済みの場合も200で、最初の取消日時をそのまま返す
export type ConversationRecordInvalidateResponse = {
  id: string;
  invalidated_at: string;
};
