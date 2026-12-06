import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PersonSummary } from "@/types/api/persons";

import { fetchPersons } from "../api";
import { buildEntryPath } from "../entry-return";
import {
  readLastSelectedPersonId,
  saveLastSelectedPersonId,
} from "../last-selected-person";
import { PersonEntry } from "./PersonEntry";
import { SelectedPersonProvider } from "./SelectedPersonProvider";

const { mockUseAuth, replaceMock } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  replaceMock: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchPersons: vi.fn(),
}));

const fetchPersonsMock = vi.mocked(fetchPersons);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

function createPerson(id: string): PersonSummary {
  return { id, display_name: `呼び名-${id}`, relationship: "mother" };
}

function setAuth(status: "loading" | "signedOut" | "signedIn") {
  mockUseAuth.mockReturnValue({
    status,
    user: status === "signedIn" ? { uid: "user-1" } : null,
    getIdToken,
  });
}

function renderEntry() {
  return render(
    <SelectedPersonProvider>
      <PersonEntry />
    </SelectedPersonProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  mockUseAuth.mockReset();
  replaceMock.mockReset();
  fetchPersonsMock.mockReset();
});

describe("PersonEntry", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");

    renderEntry();

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchPersonsMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");

    renderEntry();

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetchPersonsMock).not.toHaveBeenCalled();
  });

  it("本人が1名なら、Tokenを付けて取得し、その本人のホームへ移動する", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockResolvedValue([createPerson("a")]);

    renderEntry();

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
    expect(fetchPersonsMock).toHaveBeenCalledWith("test-token");
    expect(readLastSelectedPersonId()).toBe("a");
  });

  it("前回の本人が一覧にいれば、本人が複数でもその本人のホームへ移動する", async () => {
    setAuth("signedIn");
    saveLastSelectedPersonId("b");
    fetchPersonsMock.mockResolvedValue([createPerson("a"), createPerson("b")]);

    renderEntry();

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
    expect(readLastSelectedPersonId()).toBe("b");
  });

  it("戻り先(記録一覧)つきで開かれたら、本人を復元したあと、記録一覧へ移動する", async () => {
    setAuth("signedIn");
    saveLastSelectedPersonId("b");
    fetchPersonsMock.mockResolvedValue([createPerson("a"), createPerson("b")]);
    // 再読み込みで選択が失われた記録一覧・保存完了(UI-015)から、この形で来る
    window.history.replaceState({}, "", buildEntryPath("/records"));

    renderEntry();

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/records"));
    expect(replaceMock).not.toHaveBeenCalledWith("/home");
    expect(readLastSelectedPersonId()).toBe("b");
  });

  it("許可していない戻り先(外部URLなど)は無視して、本人ホームへ移動する", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockResolvedValue([createPerson("a")]);
    window.history.replaceState(
      {},
      "",
      "/persons?next=https%3A%2F%2Fexample.com",
    );

    renderEntry();

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
    expect(replaceMock).not.toHaveBeenCalledWith("https://example.com");
  });

  it("戻り先があっても、本人選択へ進む場合は戻り先を使わない", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockResolvedValue([createPerson("a"), createPerson("b")]);
    window.history.replaceState({}, "", buildEntryPath("/records"));

    renderEntry();

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/select"),
    );
    expect(replaceMock).not.toHaveBeenCalledWith("/records");
  });

  it("本人が0名なら、本人登録(UI-004)へ移動する", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockResolvedValue([]);

    renderEntry();

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/new"),
    );
  });

  it("前回の本人が一覧にいなければ(保存値が古い)、人数別の行き先へ進む", async () => {
    setAuth("signedIn");
    saveLastSelectedPersonId("deleted");
    fetchPersonsMock.mockResolvedValue([]);

    renderEntry();

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/new"),
    );
  });

  it("前回の本人がなく本人が複数なら、本人選択(UI-018)へ移動する", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockResolvedValue([createPerson("a"), createPerson("b")]);

    renderEntry();

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons/select"),
    );
    expect(readLastSelectedPersonId()).toBeNull();
  });

  it("取得に失敗したらエラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    fetchPersonsMock.mockRejectedValueOnce(new Error("network"));
    fetchPersonsMock.mockResolvedValueOnce([createPerson("a")]);

    renderEntry();

    expect(
      await screen.findByText("本人の情報を取得できませんでした"),
    ).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("もう一度試す"));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
    expect(fetchPersonsMock).toHaveBeenCalledTimes(2);
  });
});
