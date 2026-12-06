import { apiFetch } from "@/lib/api-client";
import type {
  ConversationRecordDetail,
  ConversationRecordInvalidateResponse,
  ConversationRecordListResponse,
  ConversationRecordSummary,
} from "@/types/api/conversation-records";

// 正式な会話記録(一覧・詳細・取消)のAPI(API設計11章)。
// TokenはFirebase認証側から受け取り、ここでは取得しない(directory-structure 5.4)

export type FetchConversationRecordsOptions = {
  // 取得する最大件数。1以上の整数(指定しなければ全件)
  limit?: number;
  // trueのとき、「大切なことば」を1件以上含む記録だけに絞る。
  // ホームの「最近の大切なことば」は limit: 1 と組み合わせる(API設計11.1)
  hasPersonWords?: boolean;
};

// API設計11.1 GET /persons/{person_id}/conversation-records：
// 本人の有効な会話記録を新しい順に取得する。0件でも空配列を返す(エラーではない)
export async function fetchConversationRecords(
  token: string,
  personId: string,
  options: FetchConversationRecordsOptions = {},
): Promise<ConversationRecordSummary[]> {
  const query = new URLSearchParams();
  if (options.hasPersonWords) {
    query.set("has_person_words", "true");
  }
  if (options.limit !== undefined) {
    query.set("limit", String(options.limit));
  }
  const suffix = query.size > 0 ? `?${query}` : "";

  const { data } = await apiFetch<ConversationRecordListResponse>(
    `/persons/${encodeURIComponent(personId)}/conversation-records${suffix}`,
    { token },
  );

  return data.records;
}

// API設計11.2 GET /conversation-records/{record_id}：記録の詳細を取得する。
// 取消済みの記録は404(ApiErrorとして呼び出し元へ伝える)
export async function fetchConversationRecord(
  token: string,
  recordId: string,
): Promise<ConversationRecordDetail> {
  const { data } = await apiFetch<ConversationRecordDetail>(
    `/conversation-records/${encodeURIComponent(recordId)}`,
    { token },
  );

  return data;
}

// API設計11.3 POST /conversation-records/{record_id}/invalidate：
// 記録を取り消す(論理削除)。取消済みの再実行も200で、最初の取消日時を返す
export async function invalidateConversationRecord(
  token: string,
  recordId: string,
): Promise<ConversationRecordInvalidateResponse> {
  const { data } = await apiFetch<ConversationRecordInvalidateResponse>(
    `/conversation-records/${encodeURIComponent(recordId)}/invalidate`,
    { token, method: "POST" },
  );

  return data;
}
