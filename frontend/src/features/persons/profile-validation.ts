// 呼び名の最大文字数(画面設計6.4。Backendの検証と同じ)
export const MAX_DISPLAY_NAME_LENGTH = 30;

// 呼び名：前後の空白を除去して、1〜30文字。問題がなければnullを返す
export function validateDisplayName(value: string): string | null {
  // Backendと同じく、サロゲートペア(絵文字など)を1文字として数える
  const length = [...value.trim()].length;

  if (length === 0) {
    return "この方の呼び名を入力してください。";
  }
  if (length > MAX_DISPLAY_NAME_LENGTH) {
    return `この方の呼び名は${MAX_DISPLAY_NAME_LENGTH}文字以内で入力してください。`;
  }
  return null;
}
