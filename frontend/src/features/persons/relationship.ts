import type { PersonRelationship } from "@/types/api/persons";

// 本人との関係の選択肢(画面設計6.4。Backend・DBの制約と同じ4値)
export const RELATIONSHIP_OPTIONS: PersonRelationship[] = [
  "mother",
  "father",
  "spouse",
  "other",
];

// 本人との関係の表示名(画面設計6.4)
export const RELATIONSHIP_LABELS: Record<PersonRelationship, string> = {
  mother: "母",
  father: "父",
  spouse: "配偶者",
  other: "その他",
};

export function isPersonRelationship(
  value: string,
): value is PersonRelationship {
  return (RELATIONSHIP_OPTIONS as string[]).includes(value);
}
