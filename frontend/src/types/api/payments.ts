export type Plan = "free" | "family";

export type PurchaseStatus =
  | "none"
  | "creating"
  | "open"
  | "pending"
  | "fulfilled"
  | "expired"
  | "failed"
  | "review_required";

export type PurchaseAction =
  "create" | "resume" | "retry_creation" | "recheck" | "none";

// API設計17.2.1 GET /me/plan、無料対象確定、購入再確認の共通Response
export type PlanState = {
  plan: Plan;
  valid_from: string | null;
  valid_until: string | null;
  free_person_id: string | null;
  selection_epoch: number;
  free_person_selection_required: boolean;
  person_count: number;
  can_add_person: boolean;
  purchase_id: string | null;
  purchase_status: PurchaseStatus;
  purchase_action: PurchaseAction;
};

export type SelectFreePersonRequest = {
  person_id: string;
  selection_epoch: number;
  only_if_sole_person?: boolean;
};

export type CheckoutResponse = {
  purchase_id: string;
  checkout_url: string;
};
