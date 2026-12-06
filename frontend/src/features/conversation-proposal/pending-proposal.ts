import type { CreateConversationSessionResponse } from "@/types/api/conversation-sessions";

// UI-010からUI-011への、通常遷移時の受け渡し用(画面設計6.11「関連API」:
// AI会話提案はUI-010実行時のPOST Responseとして取得済みとする)。
// モジュール変数のため、ページ再読み込み・直接アクセスでは自動的に空になり、
// その場合はUI-011側が既存のGETで復元する
let pending: CreateConversationSessionResponse | null = null;

export function setPendingProposal(
  value: CreateConversationSessionResponse,
): void {
  pending = value;
}

export function takePendingProposal(): CreateConversationSessionResponse | null {
  const value = pending;
  pending = null;
  return value;
}
