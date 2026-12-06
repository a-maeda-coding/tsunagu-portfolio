// 本人との関係。Backend(services/persons.py)・DBの制約と同じ4値
export type PersonRelationship = "mother" | "father" | "spouse" | "other";

// API設計7.3 GET /persons の1件分
export type PersonSummary = {
  id: string;
  display_name: string;
  relationship: PersonRelationship;
};

// API設計7.3 GET /persons のResponse
export type PersonListResponse = {
  persons: PersonSummary[];
};

// API設計7.2 POST /persons のRequest
export type PersonCreateRequest = {
  display_name: string;
  relationship: PersonRelationship;
};

// API設計7.5 PATCH /persons/{person_id} のRequest(省略した項目は変更しない。少なくとも1項目が必要)
export type PersonUpdateRequest = {
  display_name?: string;
  relationship?: PersonRelationship;
};

// API設計7.4 GET /persons/{person_id} のResponse
export type PersonDetail = PersonSummary & {
  created_at: string;
  updated_at: string;
};
