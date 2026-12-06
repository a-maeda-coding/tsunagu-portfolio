import type { PersonSummary } from "@/types/api/persons";

// ログイン後の行き先(画面設計6.3)。URLはここでは決めず、呼び出し側で対応づける
export type EntryDestination =
  | { destination: "home"; personId: string } // UI-005 本人ホーム
  | { destination: "register" } // UI-004 本人プロフィール登録
  | { destination: "select" }; // UI-018 本人選択(初回選択モード)

/**
 * GET /persons の結果と、保存済みの last_selected_person_id から行き先を決める。
 *
 * 保存済みIDは認可情報として信用せず、必ず本人一覧に存在するか照合する。
 * 一覧に存在しない場合は、保存値がないときと同じ人数別の分岐にする。
 */
export function resolveEntry(
  persons: PersonSummary[],
  lastSelectedPersonId: string | null,
): EntryDestination {
  const lastSelected = persons.find(
    (person) => person.id === lastSelectedPersonId,
  );
  if (lastSelected) {
    return { destination: "home", personId: lastSelected.id };
  }

  if (persons.length === 0) {
    return { destination: "register" };
  }

  if (persons.length === 1) {
    return { destination: "home", personId: persons[0].id };
  }

  return { destination: "select" };
}
