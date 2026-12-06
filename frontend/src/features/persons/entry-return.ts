import { RECORDS_PATH } from "@/features/conversation-records/paths";

// 入口(/persons)で本人を復元したあとの戻り先(画面設計6.3・6.15)。
// 外部URLなどへ移動させない(オープンリダイレクトの防止)ため、
// 許可した内部パスだけを受け付ける
const ENTRY_PATH = "/persons";
const RETURN_PARAM = "next";
const ALLOWED_RETURN_PATHS: readonly string[] = [RECORDS_PATH];

// 戻り先つきの入口のパス。許可していない戻り先は付けない
export function buildEntryPath(returnPath: string): string {
  if (!ALLOWED_RETURN_PATHS.includes(returnPath)) {
    return ENTRY_PATH;
  }
  return `${ENTRY_PATH}?${RETURN_PARAM}=${encodeURIComponent(returnPath)}`;
}

// URLのクエリ(location.search)から、許可した戻り先だけを取り出す。なければnull
export function parseEntryReturnPath(search: string): string | null {
  const value = new URLSearchParams(search).get(RETURN_PARAM);
  if (value === null || !ALLOWED_RETURN_PATHS.includes(value)) {
    return null;
  }
  return value;
}
