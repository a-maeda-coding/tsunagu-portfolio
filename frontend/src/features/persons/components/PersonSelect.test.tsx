import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PersonSummary } from "@/types/api/persons";
import type { PlanState } from "@/types/api/payments";
import { fetchPlan } from "@/features/payments/api";

import { fetchPersons } from "../api";
import { PersonSelect } from "./PersonSelect";

const {
  mockUseAuth,
  mockUseSelectedPerson,
  pushMock,
  replaceMock,
  selectPersonMock,
  signOutMock,
  openPlanMock,
} = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  selectPersonMock: vi.fn(),
  signOutMock: vi.fn(),
  openPlanMock: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("./SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
  usePersonSelection: () => ({ selectPerson: selectPersonMock }),
}));

vi.mock("@/features/payments/components/PlanNavigationProvider", () => ({
  usePlanNavigation: () => ({ openPlan: openPlanMock }),
}));

vi.mock("@/features/payments/api", () => ({ fetchPlan: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchPersons: vi.fn(),
}));

const fetchPersonsMock = vi.mocked(fetchPersons);
const fetchPlanMock = vi.mocked(fetchPlan);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

function createPerson(
  id: string,
  relationship: PersonSummary["relationship"] = "mother",
): PersonSummary {
  return { id, display_name: `呼び名-${id}`, relationship };
}

function makePlanState(overrides: Partial<PlanState> = {}): PlanState {
  return {
    plan: "free",
    valid_from: null,
    valid_until: null,
    free_person_id: "a",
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

function setAuth(status: "loading" | "signedOut" | "signedIn", uid = "user-1") {
  mockUseAuth.mockReturnValue({
    status,
    user: status === "signedIn" ? { uid } : null,
    getIdToken,
    signOut: signOutMock,
  });
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseSelectedPerson.mockReset();
  pushMock.mockReset();
  replaceMock.mockReset();
  selectPersonMock.mockReset();
  signOutMock.mockReset();
  fetchPersonsMock.mockReset();
  fetchPlanMock.mockReset();
  fetchPlanMock.mockResolvedValue(makePlanState());
  openPlanMock.mockReset();
});

describe("PersonSelect", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonSelect />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchPersonsMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonSelect />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetchPersonsMock).not.toHaveBeenCalled();
  });

  it("本人が0名なら、本人登録へ移動する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);
    fetchPersonsMock.mockResolvedValue([]);

    render(<PersonSelect />);

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/new"),
    );
  });

  describe("初回選択モード(本人が未選択)", () => {
    beforeEach(() => {
      setAuth("signedIn");
      mockUseSelectedPerson.mockReturnValue(null);
    });

    it("見出しと、本人の呼び名・続柄を一覧で表示する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a", "mother"),
        createPerson("b", "spouse"),
      ]);

      render(<PersonSelect />);

      expect(
        await screen.findByRole("heading", {
          name: "記録を見る方を選んでください",
        }),
      ).toBeInTheDocument();
      expect(screen.getByText("呼び名-a")).toBeInTheDocument();
      expect(screen.getByText("母")).toBeInTheDocument();
      expect(screen.getByText("呼び名-b")).toBeInTheDocument();
      expect(screen.getByText("配偶者")).toBeInTheDocument();
      expect(screen.queryByText("選択中")).not.toBeInTheDocument();
    });

    it("人を選ぶ画面なので、ふたりの人のイラストを、飾りとして表示する", async () => {
      fetchPersonsMock.mockResolvedValue([createPerson("a")]);

      const { container } = render(<PersonSelect />);
      await screen.findByText("呼び名-a");

      const illustration = container.querySelector(
        'svg[data-illustration="people"]',
      );
      expect(illustration).toHaveAttribute("aria-hidden", "true");
    });

    it("本人を選ぶと、選択して、その本人のホームへ移動する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("呼び名-b"));

      expect(selectPersonMock).toHaveBeenCalledWith("b");
      expect(replaceMock).toHaveBeenCalledWith("/home");
    });

    it("「戻る」は表示せず、ログアウトを表示する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);

      expect(
        await screen.findByRole("button", { name: "ログアウト" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "戻る" }),
      ).not.toBeInTheDocument();
    });

    it("ログアウトすると、サインアウトして、トップへ移動する(ログイン画面へは移動しない)", async () => {
      signOutMock.mockResolvedValue(undefined);
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);
      const { rerender } = render(<PersonSelect />);

      fireEvent.click(
        await screen.findByRole("button", { name: "ログアウト" }),
      );
      await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"));

      // サインアウトで未ログインになっても、ログイン画面へは移動しない
      setAuth("signedOut");
      rerender(<PersonSelect />);

      expect(signOutMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalledWith("/login");
    });
  });

  describe("本人切り替えモード(本人が選択済み)", () => {
    beforeEach(() => {
      setAuth("signedIn");
      mockUseSelectedPerson.mockReturnValue("a");
    });

    it("見出しを切り替え用にし、現在の本人に「選択中」を表示する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);

      expect(
        await screen.findByRole("heading", {
          name: "記録を見る方を切り替える",
        }),
      ).toBeInTheDocument();
      expect(screen.getAllByText("選択中")).toHaveLength(1);
    });

    it("「戻る」で、本人を変えずにホームへ移動する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);
      fireEvent.click(await screen.findByRole("button", { name: "戻る" }));

      expect(pushMock).toHaveBeenCalledWith("/home");
      expect(selectPersonMock).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: "ログアウト" }),
      ).not.toBeInTheDocument();
    });

    it("別の本人を選ぶと、その本人のホームへ移動する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("呼び名-b"));

      expect(selectPersonMock).toHaveBeenCalledWith("b");
      expect(replaceMock).toHaveBeenCalledWith("/home");
    });
  });

  describe("「新しい方を登録する」", () => {
    beforeEach(() => {
      setAuth("signedIn");
      mockUseSelectedPerson.mockReturnValue(null);
    });

    it("無料で3名未満なら表示し、押すとプラン画面へ移動する", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("新しい方を登録する"));

      await waitFor(() =>
        expect(openPlanMock).toHaveBeenCalledWith({
          source: "person-select-initial",
        }),
      );
      expect(fetchPlanMock).toHaveBeenCalledWith("test-token");
      expect(pushMock).not.toHaveBeenCalledWith("/persons/new");
    });

    it("本人切り替え中に無料で追加を選ぶと、戻り先を切り替えモードとしてプラン画面へ移動する", async () => {
      mockUseSelectedPerson.mockReturnValue("a");
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("新しい方を登録する"));

      await waitFor(() =>
        expect(openPlanMock).toHaveBeenCalledWith({
          source: "person-select-switch",
          personId: "a",
        }),
      );
      expect(pushMock).not.toHaveBeenCalledWith("/persons/new");
    });

    it("無料で押下時に3名へ増えていたら、最新一覧へ更新してプラン画面へ進まない", async () => {
      fetchPersonsMock
        .mockResolvedValueOnce([createPerson("a"), createPerson("b")])
        .mockResolvedValueOnce([
          createPerson("a"),
          createPerson("b"),
          createPerson("c"),
        ]);
      fetchPlanMock.mockResolvedValue(
        makePlanState({ person_count: 3, can_add_person: false }),
      );

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("新しい方を登録する"));

      expect(await screen.findByText("呼び名-c")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "新しい方を登録する" }),
      ).not.toBeInTheDocument();
      expect(openPlanMock).not.toHaveBeenCalled();
      expect(pushMock).not.toHaveBeenCalledWith("/persons/new");
    });

    it("有料期間中で3名未満なら、本人登録へ移動する", async () => {
      fetchPlanMock.mockResolvedValue(
        makePlanState({ plan: "family", can_add_person: true }),
      );
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("新しい方を登録する"));

      await waitFor(() =>
        expect(pushMock).toHaveBeenCalledWith("/persons/new"),
      );
      expect(openPlanMock).not.toHaveBeenCalled();
    });

    it("押下時に3名へ増えていたら、最新一覧へ更新して登録画面へ進まない", async () => {
      fetchPersonsMock
        .mockResolvedValueOnce([createPerson("a"), createPerson("b")])
        .mockResolvedValueOnce([
          createPerson("a"),
          createPerson("b"),
          createPerson("c"),
        ]);
      fetchPlanMock.mockResolvedValue(
        makePlanState({
          plan: "family",
          person_count: 3,
          can_add_person: false,
        }),
      );

      render(<PersonSelect />);
      fireEvent.click(await screen.findByText("新しい方を登録する"));

      expect(await screen.findByText("呼び名-c")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "新しい方を登録する" }),
      ).not.toBeInTheDocument();
      expect(pushMock).not.toHaveBeenCalledWith("/persons/new");
    });

    it("プラン取得失敗では本人一覧を保持し、追加だけを再確認できる", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
      ]);
      fetchPlanMock
        .mockRejectedValueOnce(new Error("network"))
        .mockResolvedValueOnce(
          makePlanState({ plan: "family", can_add_person: true }),
        );

      render(<PersonSelect />);

      expect(await screen.findByText("呼び名-a")).toBeInTheDocument();
      expect(fetchPlanMock).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByRole("button", { name: "新しい方を登録する" }),
      );

      expect(
        await screen.findByText("利用状況を確認できませんでした"),
      ).toBeInTheDocument();
      expect(screen.getByText("呼び名-a")).toBeInTheDocument();
      expect(selectPersonMock).not.toHaveBeenCalled();

      fireEvent.click(
        screen.getByRole("button", { name: "新しい方を登録する" }),
      );
      await waitFor(() =>
        expect(pushMock).toHaveBeenCalledWith("/persons/new"),
      );
      expect(fetchPlanMock).toHaveBeenCalledTimes(2);
    });

    it("3名なら表示しない", async () => {
      fetchPersonsMock.mockResolvedValue([
        createPerson("a"),
        createPerson("b"),
        createPerson("c"),
      ]);

      render(<PersonSelect />);

      await screen.findByText("呼び名-c");
      expect(screen.queryByText("新しい方を登録する")).not.toBeInTheDocument();
    });
  });

  it("取得に失敗したらエラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);
    fetchPersonsMock.mockRejectedValueOnce(new Error("network"));
    fetchPersonsMock.mockResolvedValueOnce([
      createPerson("a"),
      createPerson("b"),
    ]);

    render(<PersonSelect />);

    expect(
      await screen.findByText("本人の情報を取得できませんでした"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("もう一度試す"));

    expect(await screen.findByText("呼び名-a")).toBeInTheDocument();
  });

  it("利用者が変わったら、前の利用者の本人一覧を残さない", async () => {
    setAuth("signedIn", "user-1");
    mockUseSelectedPerson.mockReturnValue(null);
    fetchPersonsMock.mockResolvedValue([createPerson("a"), createPerson("b")]);
    const { rerender } = render(<PersonSelect />);
    await screen.findByText("呼び名-a");

    // 別の利用者の取得は、終わらない状態にして、一覧が消えることを確認する
    fetchPersonsMock.mockReturnValue(new Promise(() => {}));
    setAuth("signedIn", "user-2");
    rerender(<PersonSelect />);

    expect(screen.queryByText("呼び名-a")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});
