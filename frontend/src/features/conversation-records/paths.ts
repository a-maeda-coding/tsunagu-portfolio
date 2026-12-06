// UI-016 記録一覧のURL(画面設計6.16)
export const RECORDS_PATH = "/records";

// UI-017 記録詳細のURL(画面設計6.17)。記録IDを末尾に付ける
export function recordDetailPath(recordId: string): string {
  return `${RECORDS_PATH}/${encodeURIComponent(recordId)}`;
}
