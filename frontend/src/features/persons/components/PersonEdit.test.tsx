import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { PersonDetail } from "@/types/api/persons";

import { fetchPerson, updatePerson } from "../api";
import { PersonEdit } from "./PersonEdit";

const { mockUseAuth, mockUseSelectedPerson, pushMock, replaceMock } =
  vi.hoisted(() => ({
    mockUseAuth: vi.fn(),
    mockUseSelectedPerson: vi.fn(),
    pushMock: vi.fn(),
    replaceMock: vi.fn(),
  }));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("./SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchPerson: vi.fn(),
  updatePerson: vi.fn(),
}));

const fetchPersonMock = vi.mocked(fetchPerson);
const updatePersonMock = vi.mocked(updatePerson);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

const person: PersonDetail = {
  id: "a",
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
  });
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseSelectedPerson.mockReset();
  pushMock.mockReset();
  replaceMock.mockReset();
  fetchPersonMock.mockReset();
  updatePersonMock.mockReset();
});

describe("PersonEdit", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonEdit />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchPersonMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonEdit />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
  });

  it("本人が選択されていなければ、入口(/persons)で復元し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonEdit />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/persons"));
    expect(fetchPersonMock).not.toHaveBeenCalled();
  });

  it("選択中の本人の現在値を取得して、フォームに表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);

    render(<PersonEdit />);

    expect(await screen.findByLabelText("この方の呼び名")).toHaveValue("花子");
    expect(screen.getByLabelText("あなたから見た、この方との関係")).toHaveValue(
      "mother",
    );
    expect(fetchPersonMock).toHaveBeenCalledWith("test-token", "a");
    expect(
      screen.getByRole("heading", { name: "お話しする方のプロフィール編集" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("登録した方の呼び名と、あなたとの関係を変更できます。"),
    ).toBeInTheDocument();
    // 保存・戻る操作が、変更内容の扱いから分かる表記になっている
    expect(
      screen.getByRole("button", { name: "変更を保存する" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "変更せず戻る" }),
    ).toBeInTheDocument();
  });

  it("ご家族との関係を編集する画面なので、家のイラストを、飾りとして表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);

    render(<PersonEdit />);
    await screen.findByLabelText("この方の呼び名");

    expect(
      document.querySelector('svg[data-illustration="house"]'),
    ).toHaveAttribute("aria-hidden", "true");
  });

  it("保存すると、更新して、編集した本人のホームへ移動する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    updatePersonMock.mockResolvedValue({
      ...person,
      display_name: "花子さん",
      relationship: "spouse",
    });
    render(<PersonEdit />);
    const nameInput = await screen.findByLabelText("この方の呼び名");

    fireEvent.change(nameInput, { target: { value: "  花子さん  " } });
    fireEvent.change(screen.getByLabelText("あなたから見た、この方との関係"), {
      target: { value: "spouse" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変更を保存する" }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
    expect(updatePersonMock).toHaveBeenCalledWith("test-token", "a", {
      display_name: "花子さん",
      relationship: "spouse",
    });
  });

  it("入力が不正なら、APIを呼ばない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    render(<PersonEdit />);
    const nameInput = await screen.findByLabelText("この方の呼び名");

    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "変更を保存する" }));

    expect(
      screen.getByText("この方の呼び名を入力してください。"),
    ).toBeInTheDocument();
    expect(updatePersonMock).not.toHaveBeenCalled();
  });

  it("キャンセルすると、更新せずに、現在の本人のホームへ戻る", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    render(<PersonEdit />);
    const nameInput = await screen.findByLabelText("この方の呼び名");

    fireEvent.change(nameInput, { target: { value: "変更しかけた" } });
    fireEvent.click(screen.getByRole("button", { name: "変更せず戻る" }));

    expect(pushMock).toHaveBeenCalledWith("/home");
    expect(updatePersonMock).not.toHaveBeenCalled();
  });

  it("保存に失敗(422)したら、確認を促し、入力内容を残す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    updatePersonMock.mockRejectedValue(
      new ApiError(422, "VALIDATION_ERROR", "不正", null, null),
    );
    render(<PersonEdit />);
    const nameInput = await screen.findByLabelText("この方の呼び名");

    fireEvent.change(nameInput, { target: { value: "新しい呼び名" } });
    fireEvent.click(screen.getByRole("button", { name: "変更を保存する" }));

    expect(
      await screen.findByText("入力内容を確認してください。"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("この方の呼び名")).toHaveValue("新しい呼び名");
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("通信などで保存に失敗したら、入力内容を残して、再試行できる", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    updatePersonMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
    );
    render(<PersonEdit />);
    const nameInput = await screen.findByLabelText("この方の呼び名");

    fireEvent.change(nameInput, { target: { value: "新しい呼び名" } });
    fireEvent.click(screen.getByRole("button", { name: "変更を保存する" }));

    expect(
      await screen.findByText(/保存できませんでした。入力内容は残っています/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("この方の呼び名")).toHaveValue("新しい呼び名");
    expect(
      screen.getByRole("button", { name: "変更を保存する" }),
    ).not.toBeDisabled();
  });

  it("取得に失敗したらエラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockRejectedValueOnce(new Error("network"));
    fetchPersonMock.mockResolvedValueOnce(person);

    render(<PersonEdit />);

    expect(
      await screen.findByText("本人の情報を取得できませんでした"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("もう一度試す"));

    expect(await screen.findByLabelText("この方の呼び名")).toHaveValue("花子");
  });

  it("本人が変わったら、新しい本人の取得が終わるまで、前の本人のフォームを残さない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    const { rerender } = render(<PersonEdit />);
    await screen.findByLabelText("この方の呼び名");

    fetchPersonMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("b");
    rerender(<PersonEdit />);

    expect(screen.queryByLabelText("この方の呼び名")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("ログアウトしたら、表示していた本人のフォームを残さない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    const { rerender } = render(<PersonEdit />);
    await screen.findByLabelText("この方の呼び名");

    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);
    rerender(<PersonEdit />);

    expect(screen.queryByLabelText("この方の呼び名")).not.toBeInTheDocument();
  });
});
