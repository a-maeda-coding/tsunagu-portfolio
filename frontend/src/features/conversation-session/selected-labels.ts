import {
  getAcpThemeItems,
  getAcpThemes,
} from "@/features/conversation-preparation";

export type SelectedLabels = { theme: string; item: string };

// 途中会話にはselected_item_idしかないため、既存の固定マスタAPIから、
// 対応するテーマ名・小項目名を復元する(UI-012のReflectionScreenと同じ方法)。
// 通常の遷移で、選択の名前がまだ手元にある場合は、呼び出し側が通信を省く。
// 見つからない場合は、推測せずエラーにする
export async function findSelectedLabels(
  selectedItemId: number,
  token: string,
): Promise<SelectedLabels> {
  const { themes } = await getAcpThemes(token);
  const groups = await Promise.all(
    themes.map((theme) => getAcpThemeItems(theme.id, token)),
  );

  for (const group of groups) {
    const item = group.items.find(
      (candidate) => candidate.id === selectedItemId,
    );
    if (item) {
      return { theme: group.theme.name, item: item.name };
    }
  }

  throw new Error("SELECTED_ITEM_NOT_FOUND");
}
