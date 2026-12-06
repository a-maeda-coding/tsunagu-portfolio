import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPersons } from "@/features/persons/api";
import { ApiError } from "@/lib/api-client";
import type { PlanState } from "@/types/api/payments";
import type { PersonSummary } from "@/types/api/persons";

import { createPurchase, fetchPlan, reconcilePurchase } from "../api";
import { redirectToCheckout } from "../checkout";
import { PlanScreen } from "./PlanScreen";

const {
  clearEntryMock,
  clearSelectedPersonMock,
  mockUseAuth,
  mockUsePlanNavigation,
  mockUseSelectedPerson,
  pushMock,
  replaceMock,
  selectPersonMock,
} = vi.hoisted(() => ({
  clearEntryMock: vi.fn(),
  clearSelectedPersonMock: vi.fn(),
  mockUseAuth: vi.fn(),
  mockUsePlanNavigation: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  selectPersonMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
  usePersonSelection: () => ({
    selectPerson: selectPersonMock,
    clearSelectedPerson: clearSelectedPersonMock,
  }),
}));

vi.mock("./PlanNavigationProvider", () => ({
  usePlanNavigation: () => mockUsePlanNavigation(),
}));

vi.mock("@/features/persons/api", () => ({ fetchPersons: vi.fn() }));
vi.mock("../api", () => ({
  createPurchase: vi.fn(),
  fetchPlan: vi.fn(),
  reconcilePurchase: vi.fn(),
}));
vi.mock("../checkout", () => ({ redirectToCheckout: vi.fn() }));

const fetchPersonsMock = vi.mocked(fetchPersons);
const fetchPlanMock = vi.mocked(fetchPlan);
const createPurchaseMock = vi.mocked(createPurchase);
const reconcilePurchaseMock = vi.mocked(reconcilePurchase);
const redirectToCheckoutMock = vi.mocked(redirectToCheckout);
const getIdToken = vi.fn().mockResolvedValue("test-token");

const persons: PersonSummary[] = [
  { id: "person-a", display_name: "花子", relationship: "mother" },
  { id: "person-b", display_name: "太郎", relationship: "father" },
];

function makePlanState(overrides: Partial<PlanState> = {}): PlanState {
  return {
    plan: "free",
    valid_from: null,
    valid_until: null,
    free_person_id: "person-a",
    selection_epoch: 0,
    free_person_selection_required: false,
    person_count: 2,
    can_add_person: false,
    purchase_id: null,
    purchase_status: "none",
    purchase_action: "create",
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  clearEntryMock.mockReset();
  clearSelectedPersonMock.mockReset();
  pushMock.mockReset();
  replaceMock.mockReset();
  selectPersonMock.mockReset();
  fetchPersonsMock.mockReset();
  fetchPlanMock.mockReset();
  createPurchaseMock.mockReset();
  reconcilePurchaseMock.mockReset();
  redirectToCheckoutMock.mockReset();
  mockUseAuth.mockReturnValue({
    status: "signedIn",
    user: { uid: "user-a" },
    getIdToken,
  });
  mockUseSelectedPerson.mockReturnValue("person-a");
  mockUsePlanNavigation.mockReturnValue({
    entry: null,
    clearEntry: clearEntryMock,
  });
  fetchPersonsMock.mockResolvedValue(persons);
});

describe("PlanScreen", () => {
  it("無料プランの内容を表示し、明示操作で購入APIへ接続する", async () => {
    fetchPlanMock.mockResolvedValue(makePlanState());
    createPurchaseMock.mockResolvedValue({
      purchase_id: "purchase-a",
      checkout_url: "https://checkout.stripe.com/example",
    });

    render(<PlanScreen />);

    expect(await screen.findByText("現在：無料プラン")).toBeInTheDocument();
    expect(screen.queryByText(/テスト決済|実際の請求/)).not.toBeInTheDocument();
    // お金・プランの画面なので、コインのイラスト(飾り)を表示する
    expect(
      document.querySelector('svg[data-illustration="coin"]'),
    ).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(
      screen.getByRole("button", { name: "500円で1年間利用する" }),
    );

    await waitFor(() =>
      expect(createPurchaseMock).toHaveBeenCalledWith("test-token", undefined),
    );
    expect(redirectToCheckoutMock).toHaveBeenCalledWith(
      "https://checkout.stripe.com/example",
    );
  });

  it("有料期間中は利用可能と日本時間の有効期限を表示し、購入ボタンを出さない", async () => {
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        plan: "family",
        valid_from: "2026-10-08T09:00:00Z",
        valid_until: "2027-10-08T09:30:00Z",
        purchase_status: "fulfilled",
        purchase_action: "none",
      }),
    );

    render(<PlanScreen />);

    expect(await screen.findByText("利用可能")).toBeInTheDocument();
    expect(screen.getByText(/2027年10月8日 18:30/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "500円で1年間利用する" }),
    ).not.toBeInTheDocument();
  });

  it("進行中購入は画面表示前に再確認し、結果不明中は新規購入させない", async () => {
    const pending = makePlanState({
      purchase_id: "purchase-a",
      purchase_status: "pending",
      purchase_action: "recheck",
    });
    fetchPlanMock.mockResolvedValue(pending);
    reconcilePurchaseMock.mockResolvedValue(pending);

    render(<PlanScreen />);

    expect(await screen.findByText("確認中")).toBeInTheDocument();
    expect(reconcilePurchaseMock).toHaveBeenCalledWith(
      "test-token",
      "purchase-a",
    );
    expect(
      screen.queryByRole("button", { name: "500円で1年間利用する" }),
    ).not.toBeInTheDocument();
    expect(createPurchaseMock).not.toHaveBeenCalled();
  });

  it("review_requiredは共通エラーと再確認を表示し、購入操作を出さない", async () => {
    const reviewRequired = makePlanState({
      purchase_id: "purchase-a",
      purchase_status: "review_required",
      purchase_action: "recheck",
    });
    fetchPlanMock.mockResolvedValue(reviewRequired);
    reconcilePurchaseMock.mockResolvedValue(reviewRequired);

    render(<PlanScreen />);

    expect(await screen.findByText("通信エラー")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "再確認する" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "500円で1年間利用する" }),
    ).not.toBeInTheDocument();
    expect(reconcilePurchaseMock).toHaveBeenCalledWith(
      "test-token",
      "purchase-a",
    );
    expect(createPurchaseMock).not.toHaveBeenCalled();
  });

  it("再確認APIがretry_creationを返した場合だけ作成復旧を案内する", async () => {
    const creating = makePlanState({
      purchase_id: "purchase-a",
      purchase_status: "creating",
      purchase_action: "recheck",
    });
    const retryCreation = makePlanState({
      purchase_id: "purchase-a",
      purchase_status: "creating",
      purchase_action: "retry_creation",
    });
    fetchPlanMock.mockResolvedValue(creating);
    reconcilePurchaseMock.mockResolvedValue(retryCreation);
    createPurchaseMock.mockResolvedValue({
      purchase_id: "purchase-a",
      checkout_url: "https://checkout.stripe.com/resume",
    });

    render(<PlanScreen />);

    fireEvent.click(
      await screen.findByRole("button", { name: "購入手続きを再開する" }),
    );

    await waitFor(() =>
      expect(createPurchaseMock).toHaveBeenCalledWith(
        "test-token",
        "purchase-a",
      ),
    );
  });

  it("再開可能な既存Checkoutは購入未完了として同じ購入APIへ接続する", async () => {
    const open = makePlanState({
      purchase_id: "purchase-a",
      purchase_status: "open",
      purchase_action: "resume",
    });
    fetchPlanMock.mockResolvedValue(open);
    reconcilePurchaseMock.mockResolvedValue(open);
    createPurchaseMock.mockResolvedValue({
      purchase_id: "purchase-a",
      checkout_url: "https://checkout.stripe.com/resume",
    });

    render(<PlanScreen />);

    expect(
      await screen.findByText("購入手続きは完了していません"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "お支払いを続ける場合は、下のボタンからお進みください。",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "購入手続きを続ける" }));

    await waitFor(() =>
      expect(createPurchaseMock).toHaveBeenCalledWith("test-token", undefined),
    );
  });

  it("照合済みの期限切れ購入は購入未完了として本文なしの再購入へ接続する", async () => {
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        purchase_id: "purchase-a",
        purchase_status: "expired",
        purchase_action: "create",
      }),
    );
    createPurchaseMock.mockResolvedValue({
      purchase_id: "purchase-b",
      checkout_url: "https://checkout.stripe.com/new",
    });

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "購入手続きを続ける" }),
    );

    await waitFor(() =>
      expect(createPurchaseMock).toHaveBeenCalledWith("test-token", undefined),
    );
    expect(reconcilePurchaseMock).not.toHaveBeenCalled();
  });

  it("作成復旧にpurchase_idがなければ新規購入へ切り替えずエラーにする", async () => {
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        purchase_status: "creating",
        purchase_action: "retry_creation",
        purchase_id: null,
      }),
    );

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "購入手続きを再開する" }),
    );

    expect(
      await screen.findByText(
        "利用状況を確認できませんでした。もう一度確認してください。",
      ),
    ).toBeInTheDocument();
    expect(createPurchaseMock).not.toHaveBeenCalled();
  });

  it("状態取得失敗を無料や未払いと断定せず、購入操作を表示しない", async () => {
    fetchPlanMock.mockRejectedValue(new Error("network"));

    render(<PlanScreen />);

    expect(
      await screen.findByText(
        "利用状況を確認できませんでした。もう一度確認してください。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "再確認する" }),
    ).toBeInTheDocument();
    expect(createPurchaseMock).not.toHaveBeenCalled();
  });

  it("購入APIの409後は最新状態と更新案内を表示し、別購入を作らない", async () => {
    fetchPlanMock.mockResolvedValueOnce(makePlanState()).mockResolvedValueOnce(
      makePlanState({
        plan: "family",
        valid_until: "2027-10-08T09:30:00Z",
        purchase_status: "fulfilled",
        purchase_action: "none",
      }),
    );
    createPurchaseMock.mockRejectedValue(
      new ApiError(409, "FAMILY_PLAN_ACTIVE", "競合", null, null),
    );

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "500円で1年間利用する" }),
    );

    expect(
      await screen.findByText(
        "利用状況が更新されました。最新の状態をご確認ください。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("利用可能")).toBeInTheDocument();
    expect(createPurchaseMock).toHaveBeenCalledTimes(1);
  });

  it("購入APIで本人登録が必要と判定されたら入口を破棄して本人登録へ進む", async () => {
    fetchPlanMock.mockResolvedValue(makePlanState());
    createPurchaseMock.mockRejectedValue(
      new ApiError(
        409,
        "PERSON_REGISTRATION_REQUIRED",
        "本人登録が必要です",
        null,
        null,
      ),
    );

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "500円で1年間利用する" }),
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/new"),
    );
    expect(clearEntryMock).toHaveBeenCalled();
  });

  it("購入APIが失敗したら結果を断定せず、購入操作を残さない", async () => {
    fetchPlanMock.mockResolvedValue(makePlanState());
    createPurchaseMock.mockRejectedValue(
      new ApiError(
        503,
        "PAYMENT_STATUS_UNAVAILABLE",
        "確認できません",
        null,
        null,
      ),
    );

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "500円で1年間利用する" }),
    );

    expect(
      await screen.findByText(
        "利用状況を確認できませんでした。もう一度確認してください。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "500円で1年間利用する" }),
    ).not.toBeInTheDocument();
  });

  it("購入開始を連打してもPOSTは1回だけで、Checkout移動開始後も無効化を保つ", async () => {
    let resolvePurchase:
      | ((value: { purchase_id: string; checkout_url: string }) => void)
      | undefined;
    createPurchaseMock.mockReturnValue(
      new Promise((resolve) => {
        resolvePurchase = resolve;
      }),
    );
    fetchPlanMock.mockResolvedValue(makePlanState());

    render(<PlanScreen />);
    const purchaseButton = await screen.findByRole("button", {
      name: "500円で1年間利用する",
    });
    fireEvent.click(purchaseButton);
    fireEvent.click(purchaseButton);

    await waitFor(() => expect(createPurchaseMock).toHaveBeenCalledTimes(1));

    await act(async () =>
      resolvePurchase?.({
        purchase_id: "purchase-a",
        checkout_url: "https://checkout.stripe.com/example",
      }),
    );
    expect(
      screen.getByRole("button", { name: "購入手続きを準備しています…" }),
    ).toBeDisabled();
  });

  it("Checkoutからbfcacheで復元されたら、購入前入口と送信中状態を破棄して最新状態を取得する", async () => {
    const open = makePlanState({
      purchase_id: "purchase-a",
      purchase_status: "open",
      purchase_action: "resume",
    });
    fetchPlanMock
      .mockResolvedValueOnce(makePlanState())
      .mockResolvedValueOnce(open);
    reconcilePurchaseMock.mockResolvedValue(open);
    createPurchaseMock.mockResolvedValue({
      purchase_id: "purchase-a",
      checkout_url: "https://checkout.stripe.com/example",
    });
    mockUsePlanNavigation.mockReturnValue({
      entry: { source: "menu", personId: "person-b" },
      clearEntry: clearEntryMock,
    });

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "500円で1年間利用する" }),
    );

    await waitFor(() => expect(redirectToCheckoutMock).toHaveBeenCalled());
    expect(
      screen.getByRole("button", { name: "購入手続きを準備しています…" }),
    ).toBeDisabled();

    const pageShowEvent = new Event("pageshow");
    Object.defineProperty(pageShowEvent, "persisted", { value: true });
    act(() => window.dispatchEvent(pageShowEvent));

    expect(
      await screen.findByText("購入手続きは完了していません"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "購入手続きを続ける" }),
    ).toBeEnabled();
    expect(fetchPlanMock).toHaveBeenCalledTimes(2);
    expect(reconcilePurchaseMock).toHaveBeenCalledWith(
      "test-token",
      "purchase-a",
    );
    expect(createPurchaseMock).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: "戻る" }),
    ).not.toBeInTheDocument();
  });

  it("無料表示の戻る操作は保持した入口の本人を現在一覧で確認して戻る", async () => {
    fetchPlanMock.mockResolvedValue(makePlanState());
    mockUsePlanNavigation.mockReturnValue({
      entry: { source: "menu", personId: "person-b" },
      clearEntry: clearEntryMock,
    });

    render(<PlanScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "戻る" }));

    expect(clearEntryMock).toHaveBeenCalled();
    expect(selectPersonMock).toHaveBeenCalledWith("person-b");
    expect(replaceMock).toHaveBeenCalledWith("/home");
  });

  it("UI-018 Aから開いた無料表示の戻る操作は、本人未選択で本人選択へ戻る", async () => {
    fetchPlanMock.mockResolvedValue(makePlanState());
    mockUsePlanNavigation.mockReturnValue({
      entry: { source: "person-select-initial" },
      clearEntry: clearEntryMock,
    });

    render(<PlanScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "戻る" }));

    expect(clearEntryMock).toHaveBeenCalled();
    expect(clearSelectedPersonMock).toHaveBeenCalled();
    expect(selectPersonMock).not.toHaveBeenCalled();
    expect(replaceMock).toHaveBeenCalledWith("/persons/select");
  });

  it("UI-018 Bから開いた無料表示の戻る操作は、現在本人を維持して本人選択へ戻る", async () => {
    fetchPlanMock.mockResolvedValue(makePlanState());
    mockUsePlanNavigation.mockReturnValue({
      entry: { source: "person-select-switch", personId: "person-b" },
      clearEntry: clearEntryMock,
    });

    render(<PlanScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "戻る" }));

    expect(clearEntryMock).toHaveBeenCalled();
    expect(clearSelectedPersonMock).not.toHaveBeenCalled();
    expect(selectPersonMock).toHaveBeenCalledWith("person-b");
    expect(replaceMock).toHaveBeenCalledWith("/persons/select");
  });

  it("入口不明かつ本人未選択で複数名なら本人選択へ戻る", async () => {
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        plan: "family",
        purchase_status: "fulfilled",
        purchase_action: "none",
        valid_until: "2027-10-08T09:30:00Z",
      }),
    );
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "記録を見る方を選ぶ" }),
    );

    expect(clearSelectedPersonMock).toHaveBeenCalled();
    expect(replaceMock).toHaveBeenCalledWith("/persons/select");
  });

  it("入口不明でも前回選択した本人が現在一覧にいれば、その本人のホームへ戻る", async () => {
    window.localStorage.setItem("last_selected_person_id", "person-b");
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        plan: "family",
        purchase_status: "fulfilled",
        purchase_action: "none",
        valid_until: "2027-10-08T09:30:00Z",
      }),
    );
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "ホームへ戻る" }),
    );

    expect(selectPersonMock).toHaveBeenCalledWith("person-b");
    expect(replaceMock).toHaveBeenCalledWith("/home");
  });

  it("利用可能では保持した購入前入口を使わず、現在選択中の本人へ共通離脱する", async () => {
    mockUsePlanNavigation.mockReturnValue({
      entry: { source: "menu", personId: "person-b" },
      clearEntry: clearEntryMock,
    });
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        plan: "family",
        purchase_status: "fulfilled",
        purchase_action: "none",
        valid_until: "2027-10-08T09:30:00Z",
      }),
    );

    render(<PlanScreen />);
    expect(
      screen.queryByRole("button", { name: "戻る" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "ホームへ戻る" }),
    );

    expect(selectPersonMock).toHaveBeenCalledWith("person-a");
    expect(selectPersonMock).not.toHaveBeenCalledWith("person-b");
  });

  it("購入通信中に利用者が変わっても、前の利用者の失敗を新しい利用者へ表示しない", async () => {
    let rejectPurchase: ((reason?: unknown) => void) | undefined;
    createPurchaseMock.mockReturnValue(
      new Promise((_, reject) => {
        rejectPurchase = reject;
      }),
    );
    fetchPlanMock.mockResolvedValueOnce(makePlanState()).mockResolvedValueOnce(
      makePlanState({
        plan: "family",
        valid_until: "2027-10-08T09:30:00Z",
        purchase_status: "fulfilled",
        purchase_action: "none",
      }),
    );

    const { rerender } = render(<PlanScreen />);
    fireEvent.click(
      await screen.findByRole("button", { name: "500円で1年間利用する" }),
    );

    mockUseAuth.mockReturnValue({
      status: "signedIn",
      user: { uid: "user-b" },
      getIdToken,
    });
    rerender(<PlanScreen />);
    expect(await screen.findByText("利用可能")).toBeInTheDocument();

    await act(async () => rejectPurchase?.(new Error("network")));

    expect(screen.getByText("利用可能")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "利用状況を確認できませんでした。もう一度確認してください。",
      ),
    ).not.toBeInTheDocument();
  });

  it("本人0名なら購入を表示せず本人登録へ案内する", async () => {
    fetchPersonsMock.mockResolvedValue([]);

    render(<PlanScreen />);

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/new"),
    );
    expect(fetchPlanMock).not.toHaveBeenCalled();
    expect(clearEntryMock).toHaveBeenCalled();
  });

  it("本人一覧の取得に失敗したら、未登録とみなさず再確認だけを案内する", async () => {
    fetchPersonsMock.mockRejectedValue(new Error("network"));

    render(<PlanScreen />);

    expect(
      await screen.findByText(
        "利用状況を確認できませんでした。もう一度確認してください。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "再確認する" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "ホームへ戻る" }),
    ).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalledWith("/persons/new");
  });
});
