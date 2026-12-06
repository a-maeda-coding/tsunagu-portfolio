// 前回選択した本人ID。ログアウトしても削除せず、次のログイン後にGET /personsの結果と
// 照合してから使う(画面設計6.3・6.19)。認可情報としては信用しない
const STORAGE_KEY = "last_selected_person_id";

export function readLastSelectedPersonId(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // サーバー側の描画中や、ブラウザが保存を許可していない場合は保存なしとして扱う
    return null;
  }
}

export function saveLastSelectedPersonId(personId: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, personId);
  } catch {
    // 保存できなくても、本人の選択そのものは続けられる
  }
}
