import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getAcpThemes } from "@/features/conversation-preparation";
import type { AcpTheme } from "@/types/api/acp-masters";
import type { ConversationRecordSummary } from "@/types/api/conversation-records";

import { fetchConversationRecords } from "../api";
import { RecordList } from "./RecordList";

const { mockUseAuth, mockUseSelectedPerson, replaceMock } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  replaceMock: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
}));

vi.mock("@/features/conversation-preparation", () => ({
  getAcpThemes: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchConversationRecords: vi.fn(),
}));

const fetchMock = vi.mocked(fetchConversationRecords);
const getThemesMock = vi.mocked(getAcpThemes);

const THEMES: AcpTheme[] = [
  {
    id: 1,
    code: "theme_1",
    name: "大切にしていること・自分らしさ",
    sort_order: 1,
  },
  {
    id: 2,
    code: "theme_2",
    name: "気がかり・心配なこと",
    sort_order: 2,
  },
  {
    id: 3,
    code: "theme_3",
    name: "これからの自分・これからやりたいこと",
    sort_order: 3,
  },
  {
    id: 4,
    code: "theme_4",
    name: "これからの暮らし・過ごし方",
    sort_order: 4,
  },
  {
    id: 5,
    code: "theme_5",
    name: "重い病気になったときに大切にしたいこと",
    sort_order: 5,
  },
  {
    id: 6,
    code: "theme_6",
    name: "信頼できる人・伝えておきたいこと",
    sort_order: 6,
  },
];

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function record(
  overrides: Partial<ConversationRecordSummary> = {},
): ConversationRecordSummary {
  return {
    id: "r1",
    created_at: "2026-09-20T10:00:00+09:00",
    theme: { id: 4, name: "これからの暮らし・過ごし方" },
    selected_item: { id: 10, name: "暮らしの中で守りたいこと" },
    person_words: ["できれば家で暮らしたいかな"],
    has_reflection_only: false,
    ...overrides,
  };
}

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
  replaceMock.mockReset();
  fetchMock.mockReset();
  getThemesMock.mockReset();
  getThemesMock.mockResolvedValue({ themes: THEMES });
});

describe("RecordList(UI-016)", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<RecordList />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getThemesMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<RecordList />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getThemesMock).not.toHaveBeenCalled();
  });

  it("本人が選択されていなければ、入口(/persons)で復元し直し、記録一覧へ戻す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<RecordList />);

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/persons?next=%2Frecords"),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getThemesMock).not.toHaveBeenCalled();
  });

  it("選択中の本人の記録を、Tokenつきで取得して表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record()]);

    render(<RecordList />);

    expect(
      await screen.findByText("暮らしの中で守りたいこと"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "記録一覧" })).getByText(
        "これからの暮らし・過ごし方",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("2026年9月20日 10:00")).toBeInTheDocument();
    expect(screen.getByText("大切なことば")).toBeInTheDocument();
    expect(screen.getByText("できれば家で暮らしたいかな")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("test-token", "a");
    expect(getThemesMock).toHaveBeenCalledWith("test-token");
    const filter = screen.getByLabelText("テーマで絞り込む");
    expect(filter).toHaveValue("all");
    expect(filter).toHaveClass(
      "min-h-12",
      "border-accent-border",
      "bg-surface",
    );
  });

  it("「すべて」と既存の6テーマを表示し、選択テーマの記録だけを最新順のまま表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([
      record({
        id: "theme-4-new",
        created_at: "2026-10-02T10:00:00+09:00",
        selected_item: { id: 1, name: "テーマ4の新しい記録" },
      }),
      record({
        id: "theme-2",
        created_at: "2026-10-01T10:00:00+09:00",
        theme: { id: 2, name: "気がかり・心配なこと" },
        selected_item: { id: 2, name: "テーマ2の記録" },
      }),
      record({
        id: "theme-4-old",
        created_at: "2026-09-30T10:00:00+09:00",
        selected_item: { id: 3, name: "テーマ4の古い記録" },
      }),
    ]);

    render(<RecordList />);

    const filter = await screen.findByLabelText("テーマで絞り込む");
    expect(screen.getAllByRole("option")).toHaveLength(7);
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["すべて", ...THEMES.map((theme) => theme.name)]);

    fireEvent.change(filter, { target: { value: "4" } });

    const filteredItems = screen
      .getAllByText(/テーマ4の(新しい|古い)記録/)
      .map((element) => element.textContent);
    expect(filteredItems).toEqual(["テーマ4の新しい記録", "テーマ4の古い記録"]);
    expect(screen.queryByText("テーマ2の記録")).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "all" } });

    const allItems = screen
      .getAllByText(/^テーマ(?:4の新しい|2の|4の古い)記録$/)
      .map((element) => element.textContent);
    expect(allItems).toEqual([
      "テーマ4の新しい記録",
      "テーマ2の記録",
      "テーマ4の古い記録",
    ]);
  });

  it("選択テーマの記録がないときは、絞り込みによるEmpty stateを表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record()]);

    render(<RecordList />);

    const filter = await screen.findByLabelText("テーマで絞り込む");
    fireEvent.change(filter, { target: { value: "2" } });

    expect(
      screen.getByText("このテーマの記録はまだありません"),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "このテーマの記録はまだありません",
    );
    expect(screen.queryByText("まだ記録がありません")).not.toBeInTheDocument();
  });

  it("APIから受け取った順(新しい順)のまま表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([
      record({ id: "new", theme: { id: 1, name: "新しい記録のテーマ" } }),
      record({ id: "old", theme: { id: 2, name: "古い記録のテーマ" } }),
    ]);

    render(<RecordList />);

    await screen.findByText("新しい記録のテーマ");
    // 記録の中の「大切なことば」もlistitemなので、テーマの表示順で確認する
    const themes = screen
      .getAllByText(/記録のテーマ$/)
      .map((element) => element.textContent);
    expect(themes).toEqual(["新しい記録のテーマ", "古い記録のテーマ"]);
  });

  it("各記録から、記録詳細へのリンクがある", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record({ id: "r-1" }), record({ id: "r-2" })]);

    render(<RecordList />);

    await screen.findAllByText("詳細を見る");
    const links = screen.getAllByRole("link", { name: /の記録の詳細を見る/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/records/r-1",
      "/records/r-2",
    ]);
  });

  it("「大切なことば」が3件以上あるときは、先頭の2件だけ表示し、残りの件数を示す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([
      record({ person_words: ["ことば1", "ことば2", "ことば3", "ことば4"] }),
    ]);

    render(<RecordList />);

    await screen.findByText("ことば1");
    expect(screen.getByText("ことば2")).toBeInTheDocument();
    expect(screen.queryByText("ことば3")).not.toBeInTheDocument();
    expect(screen.getByText("ほか2件")).toBeInTheDocument();
  });

  it("「大切なことば」がなく、家族の気づきだけの記録は、「あなたの気づき」が記録されていると分かる", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([
      record({ person_words: [], has_reflection_only: false }),
    ]);

    render(<RecordList />);

    expect(
      await screen.findByText("あなたの気づきが記録されています"),
    ).toBeInTheDocument();
    expect(screen.queryByText("大切なことば")).not.toBeInTheDocument();
    expect(screen.queryByText("振り返りのみの記録")).not.toBeInTheDocument();
  });

  it("振り返り原文のみの記録は、「振り返りのみの記録」と分かる", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([
      record({ person_words: [], has_reflection_only: true }),
    ]);

    render(<RecordList />);

    expect(await screen.findByText("振り返りのみの記録")).toBeInTheDocument();
    expect(
      screen.queryByText("あなたの気づきが記録されています"),
    ).not.toBeInTheDocument();
  });

  it("記録が0件のときは、記録がまだないことが分かる表示にする(エラーにしない)", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([]);

    render(<RecordList />);

    expect(await screen.findByText("まだ記録がありません")).toBeInTheDocument();
    expect(
      screen.queryByText("このテーマの記録はまだありません"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("テーマで絞り込む")).toHaveValue("all");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("取得に失敗したら現在の画面に留まってエラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockRejectedValueOnce(new Error("network"));
    fetchMock.mockResolvedValueOnce([record()]);

    render(<RecordList />);

    expect(
      await screen.findByText("記録を取得できませんでした"),
    ).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(
      await screen.findByText("暮らしの中で守りたいこと"),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getThemesMock).toHaveBeenCalledTimes(2);
  });

  it("テーマ一覧の取得に失敗しても画面全体をエラーにし、再試行で記録とテーマを取得し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record()]);
    getThemesMock.mockRejectedValueOnce(new Error("network"));

    render(<RecordList />);

    expect(
      await screen.findByText("記録を取得できませんでした"),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("テーマで絞り込む")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(await screen.findByLabelText("テーマで絞り込む")).toHaveValue("all");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getThemesMock).toHaveBeenCalledTimes(2);
  });

  it("いつでも、ホームへ戻るリンクがある(正常・0件・エラーとも)", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockRejectedValue(new Error("network"));

    render(<RecordList />);

    await screen.findByText("記録を取得できませんでした");
    expect(screen.getByRole("link", { name: "ホームへ戻る" })).toHaveAttribute(
      "href",
      "/home",
    );
  });

  it("本人が変わったら、新しい本人の取得が終わるまで、前の本人の記録を表示しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record()]);
    const { rerender } = render(<RecordList />);
    await screen.findByText("暮らしの中で守りたいこと");

    fetchMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("b");
    rerender(<RecordList />);

    expect(
      screen.queryByText("暮らしの中で守りたいこと"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("本人切替後に前の本人のレスポンスが遅れて届いても、新しい本人の表示を維持する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    const personARecords = deferred<ConversationRecordSummary[]>();
    fetchMock
      .mockReturnValueOnce(personARecords.promise)
      .mockResolvedValueOnce([
        record({
          id: "person-b",
          selected_item: { id: 2, name: "本人Bの記録" },
        }),
      ]);

    const { rerender } = render(<RecordList />);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("test-token", "a"),
    );

    mockUseSelectedPerson.mockReturnValue("b");
    rerender(<RecordList />);

    expect(await screen.findByText("本人Bの記録")).toBeInTheDocument();

    await act(async () => {
      personARecords.resolve([
        record({
          id: "person-a",
          selected_item: { id: 1, name: "本人Aの遅延記録" },
        }),
      ]);
      await personARecords.promise;
    });

    expect(screen.getByText("本人Bの記録")).toBeInTheDocument();
    expect(screen.queryByText("本人Aの遅延記録")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("テーマ一覧の取得中は、取得済みの記録やフィルターを部分表示しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record()]);
    const themesResponse = deferred<{ themes: AcpTheme[] }>();
    getThemesMock.mockReturnValue(themesResponse.promise);

    render(<RecordList />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(
      screen.queryByText("暮らしの中で守りたいこと"),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("テーマで絞り込む")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();

    await act(async () => {
      themesResponse.resolve({ themes: THEMES });
      await themesResponse.promise;
    });

    expect(
      await screen.findByText("暮らしの中で守りたいこと"),
    ).toBeInTheDocument();
  });

  it("本人切替後にテーマ一覧の取得が失敗したら、前の本人の記録を残さず画面全体をエラーにする", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValueOnce([record()]).mockResolvedValueOnce([
      record({
        id: "person-b",
        selected_item: { id: 2, name: "本人Bの記録" },
      }),
    ]);
    getThemesMock
      .mockResolvedValueOnce({ themes: THEMES })
      .mockRejectedValueOnce(new Error("network"));

    const { rerender } = render(<RecordList />);
    await screen.findByText("暮らしの中で守りたいこと");

    mockUseSelectedPerson.mockReturnValue("b");
    rerender(<RecordList />);

    expect(
      await screen.findByText("記録を取得できませんでした"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("暮らしの中で守りたいこと"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("本人Bの記録")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("テーマで絞り込む")).not.toBeInTheDocument();
  });

  it("本人が変わったら、テーマの絞り込みを「すべて」に戻す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValueOnce([record()]).mockResolvedValueOnce([
      record({
        id: "b-theme-2",
        theme: { id: 2, name: "気がかり・心配なこと" },
        selected_item: { id: 2, name: "本人Bのテーマ2記録" },
      }),
      record({ id: "b-theme-4" }),
    ]);
    const { rerender } = render(<RecordList />);
    const filter = await screen.findByLabelText("テーマで絞り込む");
    fireEvent.change(filter, { target: { value: "4" } });
    expect(filter).toHaveValue("4");

    mockUseSelectedPerson.mockReturnValue("b");
    rerender(<RecordList />);

    expect(await screen.findByText("本人Bのテーマ2記録")).toBeInTheDocument();
    expect(screen.getByLabelText("テーマで絞り込む")).toHaveValue("all");
  });

  it("利用者が変わったら、テーマの絞り込みを「すべて」に戻して前の利用者の記録を表示しない", async () => {
    setAuth("signedIn", "user-1");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValueOnce([record()]).mockResolvedValueOnce([
      record({
        id: "user-2-theme-2",
        theme: { id: 2, name: "気がかり・心配なこと" },
        selected_item: { id: 2, name: "利用者2のテーマ2記録" },
      }),
    ]);
    const { rerender } = render(<RecordList />);
    const filter = await screen.findByLabelText("テーマで絞り込む");
    fireEvent.change(filter, { target: { value: "4" } });
    expect(filter).toHaveValue("4");

    setAuth("signedIn", "user-2");
    rerender(<RecordList />);

    expect(
      screen.queryByText("暮らしの中で守りたいこと"),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("利用者2のテーマ2記録")).toBeInTheDocument();
    expect(screen.getByLabelText("テーマで絞り込む")).toHaveValue("all");
  });

  it("ログアウトしたら、表示していた記録を残さない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchMock.mockResolvedValue([record()]);
    const { rerender } = render(<RecordList />);
    await screen.findByText("暮らしの中で守りたいこと");

    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);
    rerender(<RecordList />);

    expect(
      screen.queryByText("暮らしの中で守りたいこと"),
    ).not.toBeInTheDocument();
  });
});
