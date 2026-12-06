import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { PersonDetail, PersonSummary } from "@/types/api/persons";

import { createPerson, fetchPersons } from "../api";
import { PersonRegister } from "./PersonRegister";

const { mockUseAuth, pushMock, replaceMock, selectPersonMock, signOutMock } =
  vi.hoisted(() => ({
    mockUseAuth: vi.fn(),
    pushMock: vi.fn(),
    replaceMock: vi.fn(),
    selectPersonMock: vi.fn(),
    signOutMock: vi.fn(),
  }));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("./SelectedPersonProvider", () => ({
  usePersonSelection: () => ({ selectPerson: selectPersonMock }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchPersons: vi.fn(),
  createPerson: vi.fn(),
}));

const fetchPersonsMock = vi.mocked(fetchPersons);
const createPersonMock = vi.mocked(createPerson);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

function createSummary(id: string): PersonSummary {
  return { id, display_name: `呼び名-${id}`, relationship: "mother" };
}

const created: PersonDetail = {
  id: "new-id",
  display_name: "花子",
  relationship: "mother",
  created_at: "2026-10-03T10:00:00+09:00",
  updated_at: "2026-10-03T10:00:00+09:00",
};

function setAuth(status: "loading" | "signedOut" | "signedIn", uid = "user-1") {
  mockUseAuth.mockReturnValue({
    status,
    user: status === "signedIn" ? { uid } : null,
    getIdToken,
    signOut: signOutMock,
  });
}

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText("この方の呼び名"), {
    target: { value: "花子" },
  });
  fireEvent.change(screen.getByLabelText("あなたから見た、この方との関係"), {
    target: { value: "mother" },
  });
  fireEvent.click(screen.getByRole("button", { name: "この方を登録する" }));
}

beforeEach(() => {
  mockUseAuth.mockReset();
  pushMock.mockReset();
  replaceMock.mockReset();
  selectPersonMock.mockReset();
  signOutMock.mockReset();
  fetchPersonsMock.mockReset();
  createPersonMock.mockReset();
});

describe("PersonRegister", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");

    render(<PersonRegister />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchPersonsMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");

    render(<PersonRegister />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
  });

  it("すでに3名登録済みなら、登録画面を出さず、本人選択へ戻す", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockResolvedValue([
      createSummary("a"),
      createSummary("b"),
      createSummary("c"),
    ]);

    render(<PersonRegister />);

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/select"),
    );
    expect(screen.queryByLabelText("この方の呼び名")).not.toBeInTheDocument();
  });

  describe("初回登録(本人が0名)", () => {
    beforeEach(() => {
      setAuth("signedIn");
      fetchPersonsMock.mockResolvedValue([]);
    });

    it("操作する利用者自身ではなく、お話しする方を登録する画面だと分かる表記になっている", async () => {
      render(<PersonRegister />);

      expect(
        await screen.findByRole("heading", { name: "お話しする方の登録" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          /これからお話ししたり、「大切なことば」を記録したりする方/,
        ),
      ).toBeInTheDocument();
      // 関係欄の基準が「あなたから見た関係」であることが、ラベルから分かる
      expect(
        screen.getByLabelText("あなたから見た、この方との関係"),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "この方を登録する" }),
      ).toBeInTheDocument();
    });

    it("「登録せずログアウト」を表示し、「キャンセル」は表示しない", async () => {
      render(<PersonRegister />);

      expect(
        await screen.findByRole("button", { name: "登録せずログアウト" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "キャンセル" }),
      ).not.toBeInTheDocument();
    });

    it("登録せずログアウトすると、登録APIは呼ばず、トップへ移動する(ログイン画面へは移動しない)", async () => {
      signOutMock.mockResolvedValue(undefined);
      const { rerender } = render(<PersonRegister />);

      fireEvent.click(
        await screen.findByRole("button", { name: "登録せずログアウト" }),
      );
      await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"));

      setAuth("signedOut");
      rerender(<PersonRegister />);

      expect(createPersonMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalledWith("/login");
    });
  });

  describe("本人追加(本人が1名以上)", () => {
    beforeEach(() => {
      setAuth("signedIn");
      fetchPersonsMock.mockResolvedValue([createSummary("a")]);
    });

    it("「キャンセル」を表示し、押すと登録せず本人選択へ戻る", async () => {
      render(<PersonRegister />);

      fireEvent.click(
        await screen.findByRole("button", { name: "キャンセル" }),
      );

      expect(pushMock).toHaveBeenCalledWith("/persons/select");
      expect(createPersonMock).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: "登録せずログアウト" }),
      ).not.toBeInTheDocument();
    });
  });

  describe("登録", () => {
    beforeEach(() => {
      setAuth("signedIn");
      fetchPersonsMock.mockResolvedValue([]);
    });

    it("登録に成功したら、登録した本人を選択して、ホームへ移動する", async () => {
      createPersonMock.mockResolvedValue(created);
      render(<PersonRegister />);
      await screen.findByLabelText("この方の呼び名");

      fillAndSubmit();

      await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
      expect(createPersonMock).toHaveBeenCalledWith("test-token", {
        display_name: "花子",
        relationship: "mother",
      });
      expect(selectPersonMock).toHaveBeenCalledWith("new-id");
    });

    it("入力が不正なら、APIを呼ばない", async () => {
      render(<PersonRegister />);
      await screen.findByLabelText("この方の呼び名");

      fireEvent.click(screen.getByRole("button", { name: "この方を登録する" }));

      expect(createPersonMock).not.toHaveBeenCalled();
    });

    it("上限に達していた(409)ら、そのメッセージを表示し、入力内容を残す", async () => {
      createPersonMock.mockRejectedValue(
        new ApiError(409, "PERSON_LIMIT_REACHED", "上限", null, null),
      );
      render(<PersonRegister />);
      await screen.findByLabelText("この方の呼び名");

      fillAndSubmit();

      expect(
        await screen.findByText("登録できる本人は最大3名です。"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("この方の呼び名")).toHaveValue("花子");
      expect(replaceMock).not.toHaveBeenCalled();
      expect(selectPersonMock).not.toHaveBeenCalled();
    });

    it("無料プランで追加できない(403)なら、プランの案内を表示し、入力内容を残す", async () => {
      createPersonMock.mockRejectedValue(
        new ApiError(403, "FAMILY_PLAN_REQUIRED", "要プラン", null, null),
      );
      render(<PersonRegister />);
      await screen.findByLabelText("この方の呼び名");

      fillAndSubmit();

      expect(
        await screen.findByText(
          "新しい方を登録するには、つなぐプラスが必要です。本人選択画面からプランをご確認ください。",
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("この方の呼び名")).toHaveValue("花子");
      expect(replaceMock).not.toHaveBeenCalled();
      expect(selectPersonMock).not.toHaveBeenCalled();
    });

    it("入力不正(422)なら、確認を促し、入力内容を残す", async () => {
      createPersonMock.mockRejectedValue(
        new ApiError(422, "VALIDATION_ERROR", "不正", null, null),
      );
      render(<PersonRegister />);
      await screen.findByLabelText("この方の呼び名");

      fillAndSubmit();

      expect(
        await screen.findByText("入力内容を確認してください。"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("この方の呼び名")).toHaveValue("花子");
    });

    it("通信などで失敗したら、入力内容を残して、再試行を案内する", async () => {
      createPersonMock.mockRejectedValue(
        new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
      );
      render(<PersonRegister />);
      await screen.findByLabelText("この方の呼び名");

      fillAndSubmit();

      expect(
        await screen.findByText(/登録できませんでした。入力内容は残っています/),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("この方の呼び名")).toHaveValue("花子");
      expect(
        screen.getByRole("button", { name: "この方を登録する" }),
      ).not.toBeDisabled();
    });
  });

  it("一覧の取得に失敗したらエラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockRejectedValueOnce(new Error("network"));
    fetchPersonsMock.mockResolvedValueOnce([]);

    render(<PersonRegister />);

    expect(
      await screen.findByText("本人の情報を取得できませんでした"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("もう一度試す"));

    expect(await screen.findByLabelText("この方の呼び名")).toBeInTheDocument();
  });

  it("利用者が変わったら、前の利用者の画面を残さない", async () => {
    setAuth("signedIn", "user-1");
    fetchPersonsMock.mockResolvedValue([]);
    const { rerender } = render(<PersonRegister />);
    await screen.findByLabelText("この方の呼び名");

    fetchPersonsMock.mockReturnValue(new Promise(() => {}));
    setAuth("signedIn", "user-2");
    rerender(<PersonRegister />);

    expect(screen.queryByLabelText("この方の呼び名")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});
