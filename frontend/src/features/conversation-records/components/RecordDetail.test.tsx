import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { ConversationRecordDetail } from "@/types/api/conversation-records";

import { fetchConversationRecord, invalidateConversationRecord } from "../api";
import { RecordDetail } from "./RecordDetail";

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchConversationRecord: vi.fn(),
  invalidateConversationRecord: vi.fn(),
}));

const fetchMock = vi.mocked(fetchConversationRecord);
const invalidateMock = vi.mocked(invalidateConversationRecord);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

// 選択中の本人(p1)の記録
const detail: ConversationRecordDetail = {
  id: "r1",
  person_id: "p1",
  created_at: "2026-09-20T10:00:00+09:00",
  theme: { id: 4, name: "これからの暮らし・過ごし方" },
  selected_item: { id: 10, name: "暮らしの中で守りたいこと" },
  conversation_note:
    "母は「できれば家で暮らしたいかな」と話していた。\n畑も気になる様子だった。",
  person_words: [
    { id: "w2", text: "二番目のことば", sort_order: 3 },
    { id: "w1", text: "できれば家で暮らしたいかな", sort_order: 1 },
  ],
  family_insights: [
    { id: "f1", text: "畑の様子も気になっているのかな", sort_order: 2 },
  ],
  conversation_suggestion: {
    opening_phrase: "最近、庭で過ごす時間はどう？",
    follow_up_phrases: ["どんなところが好きなの？"],
  },
};

function setAuth(status: "loading" | "signedOut" | "signedIn", uid = "user-1") {
  mockUseAuth.mockReturnValue({
    status,
    user: status === "signedIn" ? { uid } : null,
    getIdToken,
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function renderReady(overrides: Partial<ConversationRecordDetail> = {}) {
  setAuth("signedIn");
  fetchMock.mockResolvedValue({ ...detail, ...overrides });
  const view = render(<RecordDetail recordId="r1" />);
  await screen.findByText("大切なことば");
  return view;
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseSelectedPerson.mockReset();
  mockUseSelectedPerson.mockReturnValue("p1");
  replaceMock.mockReset();
  fetchMock.mockReset();
  invalidateMock.mockReset();
});

describe("RecordDetail(UI-017)の表示", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");

    render(<RecordDetail recordId="r1" />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");

    render(<RecordDetail recordId="r1" />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("記録をTokenつきで取得し、設計どおりの順番で区分を表示する", async () => {
    await renderReady();

    expect(fetchMock).toHaveBeenCalledWith("test-token", "r1");
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      "大切なことば",
      "あなたの気づき",
      "振り返り原文",
      "今回の会話情報",
      "当時のAI会話提案",
      "この記録の取消",
    ]);
  });

  it("「大切なことば」を、sort_orderの順に、保存された表現のまま表示する", async () => {
    await renderReady();

    const section = screen
      .getByRole("heading", { name: "大切なことば" })
      .closest("section")!;
    const words = within(section)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(words).toEqual(["できれば家で暮らしたいかな", "二番目のことば"]);
  });

  it("本人のことばと、あなたの気づきを、区別して表示する", async () => {
    await renderReady();

    const insights = screen
      .getByRole("heading", { name: "あなたの気づき" })
      .closest("section")!;
    expect(
      within(insights).getByText("畑の様子も気になっているのかな"),
    ).toBeInTheDocument();
    expect(
      within(insights).getByText(/ご本人のことばではなく/),
    ).toBeInTheDocument();
    expect(
      within(insights).queryByText("できれば家で暮らしたいかな"),
    ).not.toBeInTheDocument();
  });

  it("振り返り原文を、改行も含めて、そのまま表示する", async () => {
    await renderReady();

    const note = screen.getByText(
      /母は「できれば家で暮らしたいかな」と話していた/,
    );
    expect(note).toHaveTextContent("畑も気になる様子だった。");
    expect(note.textContent).toContain("\n");
  });

  it("今回の会話情報(テーマ・項目・記録日時)を表示する", async () => {
    await renderReady();

    const info = screen
      .getByRole("heading", { name: "今回の会話情報" })
      .closest("section")!;
    expect(within(info).getByText("これからの暮らし・過ごし方")).toBeVisible();
    expect(within(info).getByText("暮らしの中で守りたいこと")).toBeVisible();
    expect(within(info).getByText("2026年9月20日 10:00")).toBeVisible();
  });

  it("当時のAI会話提案は、折りたたまれていて、参考情報であることが分かる", async () => {
    await renderReady();

    const summary = screen.getByText("当時の会話提案を見る");
    const details = summary.closest("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(
      within(details).getByText(
        /ご本人の意思や、実際に質問した内容ではありません/,
      ),
    ).toBeInTheDocument();

    fireEvent.click(summary);
    expect(details).toHaveAttribute("open");
    expect(
      within(details).getByText("最近、庭で過ごす時間はどう？"),
    ).toBeInTheDocument();
    expect(
      within(details).getByText("どんなところが好きなの？"),
    ).toBeInTheDocument();
  });

  it("ACP記録が0件の記録(原文のみ)でも、各区分に「記録されていません」と表示する", async () => {
    await renderReady({
      person_words: [],
      family_insights: [],
      conversation_suggestion: {
        opening_phrase: "話しかけ方",
        follow_up_phrases: [],
      },
    });

    expect(
      screen.getByText("大切なことばは記録されていません。"),
    ).toBeVisible();
    expect(
      screen.getByText("あなたの気づきは記録されていません。"),
    ).toBeVisible();
    expect(screen.queryByText("次の一歩")).not.toBeInTheDocument();
    expect(
      screen.getByText(/母は「できれば家で暮らしたいかな」/),
    ).toBeVisible();
  });

  it.each([404, 403])(
    "%sのときは、表示できない旨を案内し、記録一覧へ戻れる(取消の操作は出さない)",
    async (status) => {
      setAuth("signedIn");
      fetchMock.mockRejectedValue(
        new ApiError(status, "NOT_FOUND", "なし", null, null),
      );

      render(<RecordDetail recordId="r1" />);

      expect(
        await screen.findByText("この記録は表示できません"),
      ).toBeInTheDocument();
      // 理由を断定せず、どの場合にも当てはまる案内にする
      expect(
        screen.getByText("記録一覧から、もう一度ご確認ください。"),
      ).toBeInTheDocument();
      expect(screen.queryByText(/取り消された可能性/)).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "記録一覧へ" })).toHaveAttribute(
        "href",
        "/records",
      );
      expect(
        screen.queryByRole("button", { name: "この記録を取り消す" }),
      ).not.toBeInTheDocument();
    },
  );

  it("通信などで取得に失敗したら、エラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    fetchMock.mockRejectedValueOnce(new Error("network"));
    fetchMock.mockResolvedValueOnce(detail);

    render(<RecordDetail recordId="r1" />);

    expect(
      await screen.findByText("記録を取得できませんでした"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(await screen.findByText("大切なことば")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("選択中の本人がいなければ、本人を選び直す入口(/persons)へ移動し、記録を取得しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<RecordDetail recordId="r1" />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/persons"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("選択中の本人の記録でなければ、記録の内容も取消の操作も表示しない", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue({ ...detail, person_id: "other-person" });

    render(<RecordDetail recordId="r1" />);

    expect(
      await screen.findByText("この記録は表示できません"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("記録一覧から、もう一度ご確認ください。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("大切なことば")).not.toBeInTheDocument();
    expect(screen.queryByText(/母は「できれば家で/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "この記録を取り消す" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "記録一覧へ" })).toHaveAttribute(
      "href",
      "/records",
    );
    expect(invalidateMock).not.toHaveBeenCalled();
  });

  it("本人が切り替わったら、新しい本人の取得が終わるまで、前の本人の記録を表示しない", async () => {
    const { rerender } = await renderReady();

    fetchMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);

    expect(screen.queryByText("大切なことば")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
    // 切り替え後の本人で、あらためて記録を取得し直す
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("本人が切り替わったあとに、前の本人の取得結果が返っても、表示しない", async () => {
    setAuth("signedIn");
    const first = deferred<ConversationRecordDetail>();
    fetchMock.mockReturnValueOnce(first.promise);
    const { rerender } = render(<RecordDetail recordId="r1" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // 本人p1の取得中に、本人p2へ切り替わる
    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    await act(async () => first.resolve(detail));

    expect(screen.queryByText("大切なことば")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "この記録を取り消す" }),
    ).not.toBeInTheDocument();
  });

  it("本人が切り替わったら、開いていた取消の確認ダイアログも閉じる", async () => {
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fetchMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("切り替え先の本人の記録が表示できても、前の本人での取消失敗の案内は表示しない", async () => {
    invalidateMock.mockRejectedValue(new Error("network"));
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    fireEvent.click(screen.getByRole("button", { name: "記録を取り消す" }));
    expect(
      await screen.findByText("取消の結果を確認できませんでした"),
    ).toBeInTheDocument();

    fetchMock.mockResolvedValue({ ...detail, person_id: "p2" });
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);

    expect(
      await screen.findByRole("button", { name: "この記録を取り消す" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("取消の結果を確認できませんでした"),
    ).not.toBeInTheDocument();
  });

  it("切り替え先の本人の記録が表示できても、前の本人で開いていた確認ダイアログは開かない", async () => {
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fetchMock.mockResolvedValue({ ...detail, person_id: "p2" });
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);

    expect(
      await screen.findByRole("button", { name: "この記録を取り消す" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("本人A→B→Aと切り替えて元の本人へ戻っても、前に開いていた取消の確認ダイアログは再表示されない", async () => {
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // 本人Bへ切り替える
    fetchMock.mockResolvedValue({ ...detail, person_id: "p2" });
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);
    await screen.findByRole("button", { name: "この記録を取り消す" });

    // 本人Aへ戻る
    fetchMock.mockResolvedValue({ ...detail, person_id: "p1" });
    mockUseSelectedPerson.mockReturnValue("p1");
    rerender(<RecordDetail recordId="r1" />);

    expect(
      await screen.findByRole("button", { name: "この記録を取り消す" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("本人A→B→Aと切り替えて元の本人へ戻っても、前の取消結果不明の案内は再表示されない", async () => {
    invalidateMock.mockRejectedValue(new Error("network"));
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    fireEvent.click(screen.getByRole("button", { name: "記録を取り消す" }));
    expect(
      await screen.findByText("取消の結果を確認できませんでした"),
    ).toBeInTheDocument();

    // 本人Bへ切り替える
    fetchMock.mockResolvedValue({ ...detail, person_id: "p2" });
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<RecordDetail recordId="r1" />);
    await screen.findByRole("button", { name: "この記録を取り消す" });

    // 本人Aへ戻る
    fetchMock.mockResolvedValue({ ...detail, person_id: "p1" });
    mockUseSelectedPerson.mockReturnValue("p1");
    rerender(<RecordDetail recordId="r1" />);

    expect(
      await screen.findByRole("button", { name: "この記録を取り消す" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("取消の結果を確認できませんでした"),
    ).not.toBeInTheDocument();
  });

  it("「記録一覧へ」は、取消のAPIを呼ばない通常の離脱で、一覧へのリンクである", async () => {
    await renderReady();

    expect(screen.getByRole("link", { name: "記録一覧へ" })).toHaveAttribute(
      "href",
      "/records",
    );
    expect(invalidateMock).not.toHaveBeenCalled();
  });

  it("記録が変わったら、新しい記録の取得が終わるまで、前の記録を表示しない", async () => {
    const { rerender } = await renderReady();

    fetchMock.mockReturnValue(new Promise(() => {}));
    rerender(<RecordDetail recordId="r2" />);

    expect(screen.queryByText("大切なことば")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("ログアウトしたら、表示していた記録を残さない", async () => {
    const { rerender } = await renderReady();

    setAuth("signedOut");
    rerender(<RecordDetail recordId="r1" />);

    expect(screen.queryByText("大切なことば")).not.toBeInTheDocument();
  });
});

describe("RecordDetail(UI-017)の取消", () => {
  async function openDialog() {
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    return screen.getByRole("dialog");
  }

  it("確認ダイアログに、取消でどこに使われなくなるかを示し、復帰や削除を断定する表現を含めない", async () => {
    const dialog = await openDialog();

    expect(
      within(dialog).getByText("この会話記録を取り消しますか？"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "取り消すと、この記録は次の場所で使われなくなります。",
      ),
    ).toBeVisible();
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(3);
    expect(
      within(dialog).getByText("記録一覧に表示されなくなります"),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        "ホームの「最近の大切なことば」に表示されなくなります",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        "過去の「大切なことば」として、次の会話の参考に使われなくなります",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "記録を取り消す" }),
    ).toHaveClass("bg-danger", "hover:bg-danger-hover");
    const text = dialog.textContent ?? "";
    expect(text).not.toMatch(/削除|永久|復帰できない|元に戻せない/);
    expect(invalidateMock).not.toHaveBeenCalled();
  });

  it("キャンセルすると、取消せずに、詳細に留まる", async () => {
    await openDialog();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(invalidateMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getByText("大切なことば")).toBeInTheDocument();
  });

  it("確定すると、取消APIを呼び、成功したら記録一覧へ移動する(取消済みの詳細に留まらない)", async () => {
    invalidateMock.mockResolvedValue({
      id: "r1",
      invalidated_at: "2026-09-20T11:00:00+09:00",
    });
    await openDialog();

    fireEvent.click(screen.getByRole("button", { name: "記録を取り消す" }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/records"));
    expect(invalidateMock).toHaveBeenCalledExactlyOnceWith("test-token", "r1");
  });

  it("取消の結果が分からないときは、取消済みとも未取消とも断定せず、同じ操作を繰り返せると案内する", async () => {
    invalidateMock.mockRejectedValueOnce(new Error("network"));
    invalidateMock.mockResolvedValueOnce({
      id: "r1",
      invalidated_at: "2026-09-20T11:00:00+09:00",
    });
    await openDialog();

    fireEvent.click(screen.getByRole("button", { name: "記録を取り消す" }));

    expect(
      await screen.findByText("取消の結果を確認できませんでした"),
    ).toBeVisible();
    expect(
      screen.getByText(/取消が完了したかどうか、確認できませんでした/),
    ).toBeVisible();
    expect(
      screen.getByText(/同じ操作を繰り返しても問題ありません/),
    ).toBeVisible();
    expect(replaceMock).not.toHaveBeenCalled();
    // 実際の取消結果は分からないため、どちらかを断定する表現は使わない
    expect(
      screen.queryByText(/まだ取り消されていません/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/取り消されました|取消済み/),
    ).not.toBeInTheDocument();
    // 詳細の内容は、そのまま表示されている
    expect(screen.getByText("大切なことば")).toBeInTheDocument();

    // もう一度、取消を試せる
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    fireEvent.click(screen.getByRole("button", { name: "記録を取り消す" }));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/records"));
    expect(invalidateMock).toHaveBeenCalledTimes(2);
  });

  it("取消の送信中は、確認の操作を連打しても、取消を1回しか送らない", async () => {
    const pending = deferred<{ id: string; invalidated_at: string }>();
    invalidateMock.mockReturnValue(pending.promise);
    await openDialog();

    const confirm = screen.getByRole("button", { name: "記録を取り消す" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(invalidateMock).toHaveBeenCalledTimes(1));

    expect(screen.getByRole("button", { name: "キャンセル" })).toBeDisabled();
    await act(async () =>
      pending.resolve({
        id: "r1",
        invalidated_at: "2026-09-20T11:00:00+09:00",
      }),
    );
    expect(invalidateMock).toHaveBeenCalledTimes(1);
  });

  it("取消の応答を待つ間に画面を離れたら、応答後に一覧へ移動しない", async () => {
    const pending = deferred<{ id: string; invalidated_at: string }>();
    invalidateMock.mockReturnValue(pending.promise);
    const view = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この記録を取り消す" }));
    fireEvent.click(screen.getByRole("button", { name: "記録を取り消す" }));
    await waitFor(() => expect(invalidateMock).toHaveBeenCalledTimes(1));

    view.unmount();
    await act(async () =>
      pending.resolve({
        id: "r1",
        invalidated_at: "2026-09-20T11:00:00+09:00",
      }),
    );

    expect(replaceMock).not.toHaveBeenCalled();
  });
});
