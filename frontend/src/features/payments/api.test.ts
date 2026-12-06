import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PlanState } from "@/types/api/payments";

import {
  createPurchase,
  fetchPlan,
  reconcilePurchase,
  selectFreePerson,
} from "./api";

const planState: PlanState = {
  plan: "free",
  valid_from: null,
  valid_until: null,
  free_person_id: "person-a",
  selection_epoch: 0,
  free_person_selection_required: false,
  person_count: 1,
  can_add_person: false,
  purchase_id: null,
  purchase_status: "none",
  purchase_action: "create",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8000/api/v1");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("plan API", () => {
  it("GET /me/planで利用状態を取得する", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(planState));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchPlan("token")).resolves.toEqual(planState);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:8000/api/v1/me/plan",
    );
    expect(
      new Headers(fetchMock.mock.calls[0][1].headers).get("Authorization"),
    ).toBe("Bearer token");
  });

  it("PUT /me/free-personへ無料対象の確定条件を送る", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(planState));
    vi.stubGlobal("fetch", fetchMock);

    await selectFreePerson("token", {
      person_id: "person-a",
      selection_epoch: 3,
      only_if_sole_person: true,
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:8000/api/v1/me/free-person",
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("PUT");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      person_id: "person-a",
      selection_epoch: 3,
      only_if_sole_person: true,
    });
  });

  it("通常の購入開始では本文を送らない", async () => {
    const checkout = {
      purchase_id: "purchase-a",
      checkout_url: "https://checkout.stripe.com/example",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(checkout, 201));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createPurchase("token")).resolves.toEqual(checkout);
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
  });

  it("作成復旧では対象のretry_purchase_idだけを送る", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        purchase_id: "purchase-a",
        checkout_url: "https://checkout.stripe.com/example",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await createPurchase("token", "purchase-a");

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      retry_purchase_id: "purchase-a",
    });
  });

  it("POST /me/purchases/{id}/reconcileで状態を再確認する", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(planState));
    vi.stubGlobal("fetch", fetchMock);

    await reconcilePurchase("token", "purchase/a");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:8000/api/v1/me/purchases/purchase%2Fa/reconcile",
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
  });
});
