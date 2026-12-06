import { apiFetch } from "@/lib/api-client";
import type {
  CheckoutResponse,
  PlanState,
  SelectFreePersonRequest,
} from "@/types/api/payments";

export async function fetchPlan(token: string): Promise<PlanState> {
  const { data } = await apiFetch<PlanState>("/me/plan", { token });
  return data;
}

export async function selectFreePerson(
  token: string,
  input: SelectFreePersonRequest,
): Promise<PlanState> {
  const { data } = await apiFetch<PlanState>("/me/free-person", {
    method: "PUT",
    token,
    body: JSON.stringify(input),
  });
  return data;
}

export async function createPurchase(
  token: string,
  retryPurchaseId?: string,
): Promise<CheckoutResponse> {
  const { data } = await apiFetch<CheckoutResponse>("/me/purchases", {
    method: "POST",
    token,
    ...(retryPurchaseId
      ? { body: JSON.stringify({ retry_purchase_id: retryPurchaseId }) }
      : {}),
  });
  return data;
}

export async function reconcilePurchase(
  token: string,
  purchaseId: string,
): Promise<PlanState> {
  const { data } = await apiFetch<PlanState>(
    `/me/purchases/${encodeURIComponent(purchaseId)}/reconcile`,
    { method: "POST", token },
  );
  return data;
}
