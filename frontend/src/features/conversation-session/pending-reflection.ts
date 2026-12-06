import type { ConversationSession } from "@/types/api/conversation-sessions";

// UI-011からUI-012への通常遷移で、取得済みの提案を一度だけ引き継ぐ。
// 再読み込み・ホームからの再開では空になり、既存GETで復元する。
export type ReflectionSession = Pick<
  ConversationSession,
  | "id"
  | "person_id"
  | "selected_item_id"
  | "opening_phrase"
  | "follow_up_phrases"
  | "conversation_note"
  | "current_stage"
>;

let pending: ReflectionSession | null = null;

export function setPendingReflection(session: ReflectionSession): void {
  pending = session;
}

export function takePendingReflection(): ReflectionSession | null {
  const session = pending;
  pending = null;
  return session;
}
