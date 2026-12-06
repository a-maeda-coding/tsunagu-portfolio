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
import type {
  ConversationSession,
  DraftCandidate,
} from "@/types/api/conversation-sessions";

import {
  completeConversationSession,
  fetchConversationSession,
  updateConversationSessionStage,
} from "../api";
import { findSelectedLabels } from "../selected-labels";
import { FinalConfirmation } from "./FinalConfirmation";

const {
  mockUseAuth,
  mockUseSelectedPerson,
  mockUsePreparation,
  pushMock,
  replaceMock,
  markCompletedMock,
} = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  mockUsePreparation: vi.fn(),
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  markCompletedMock: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
}));

vi.mock("@/features/conversation-preparation", () => ({
  useConversationPreparation: () => mockUsePreparation(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchConversationSession: vi.fn(),
  completeConversationSession: vi.fn(),
  updateConversationSessionStage: vi.fn(),
}));

vi.mock("../selected-labels", () => ({
  findSelectedLabels: vi.fn(),
}));

vi.mock("./ConversationCompletionProvider", () => ({
  useConversationCompletion: () => ({ markCompleted: markCompletedMock }),
}));

const fetchSessionMock = vi.mocked(fetchConversationSession);
const completeMock = vi.mocked(completeConversationSession);
const updateStageMock = vi.mocked(updateConversationSessionStage);
const findLabelsMock = vi.mocked(findSelectedLabels);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

function candidate(
  draftId: string,
  text: string,
  category: DraftCandidate["category"],
  includeInRecord = true,
): DraftCandidate {
  return {
    draft_id: draftId,
    text,
    category,
    include_in_record: includeInRecord,
  };
}

const candidates: DraftCandidate[] = [
  candidate("d1", "できれば家で暮らしたいかな", "person_words"),
  candidate("d2", "畑の様子も気になっているのかな", "family_insight"),
  candidate("d3", "二番目のことば", "person_words"),
  candidate("d4", "今回は残さないことば", "person_words", false),
  candidate("d5", "分類できなかった候補", "uncertain", false),
];

const session: ConversationSession = {
  id: "s1",
  person_id: "p1",
  selected_item_id: 10,
  opening_phrase: "最近、庭で過ごす時間はどう？",
  follow_up_phrases: ["どんなところが好きなの？"],
  conversation_note:
    "母は「できれば家で暮らしたいかな」と話していた。\n畑も気になる様子だった。",
  draft_candidates: candidates,
  current_stage: "confirmation",
  created_at: "2026-10-11T10:00:00+09:00",
  updated_at: "2026-10-11T10:30:00+09:00",
};

const completed = { record_id: "r1", created_at: "2026-10-11T11:00:00+09:00" };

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

async function renderReady(overrides: Partial<ConversationSession> = {}) {
  setAuth("signedIn");
  fetchSessionMock.mockResolvedValue({ ...session, ...overrides });
  const view = render(<FinalConfirmation />);
  await screen.findByRole("heading", { name: "今回の会話" });
  return view;
}

function sectionOf(name: string) {
  return screen.getByRole("heading", { name }).closest("section")!;
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseSelectedPerson.mockReset();
  mockUseSelectedPerson.mockReturnValue("p1");
  mockUsePreparation.mockReset();
  mockUsePreparation.mockReturnValue({
    selection: { theme: null, item: null },
  });
  pushMock.mockReset();
  replaceMock.mockReset();
  markCompletedMock.mockReset();
  fetchSessionMock.mockReset();
  completeMock.mockReset();
  updateStageMock.mockReset();
  findLabelsMock.mockReset();
  findLabelsMock.mockResolvedValue({
    theme: "これからの暮らし・過ごし方",
    item: "暮らしの中で守りたいこと",
  });
});

describe("FinalConfirmation(UI-014)の表示", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");

    render(<FinalConfirmation />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchSessionMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");

    render(<FinalConfirmation />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetchSessionMock).not.toHaveBeenCalled();
  });

  it("本人が選択されていなければ、ホームへ戻し、何も取得しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<FinalConfirmation />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
    expect(fetchSessionMock).not.toHaveBeenCalled();
  });

  it("選択中の本人の途中会話をTokenつきで取得し、設計どおりの順番で区分を表示する", async () => {
    await renderReady();

    expect(fetchSessionMock).toHaveBeenCalledWith("test-token", "p1");
    expect(
      screen.getByRole("heading", { level: 1, name: "最終確認" }),
    ).toBeInTheDocument();
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      "今回の会話",
      "大切なことば",
      "あなたの気づき",
      "AI会話提案",
    ]);
  });

  it("テーマ・小項目・振り返り原文を、改行も含めて、そのまま表示する", async () => {
    await renderReady();

    const conversation = sectionOf("今回の会話");
    expect(
      within(conversation).getByText("これからの暮らし・過ごし方"),
    ).toBeVisible();
    expect(
      within(conversation).getByText("暮らしの中で守りたいこと"),
    ).toBeVisible();
    const note = within(conversation).getByText(
      /母は「できれば家で暮らしたいかな」と話していた/,
    );
    expect(note).toHaveTextContent("畑も気になる様子だった。");
    expect(note.textContent).toContain("\n");
  });

  it("「大切なことば」は、保存対象に選んだ本人のことばだけを、順番どおりに表示する", async () => {
    await renderReady();

    const words = within(sectionOf("大切なことば"))
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(words).toEqual(["できれば家で暮らしたいかな", "二番目のことば"]);
  });

  it("「あなたの気づき」は、本人のことばと分けて、保存対象のものだけを表示する", async () => {
    await renderReady();

    const insights = sectionOf("あなたの気づき");
    expect(
      within(insights).getByText("畑の様子も気になっているのかな"),
    ).toBeVisible();
    expect(within(insights).getByText(/ご本人のことばではなく/)).toBeVisible();
    expect(
      within(insights).queryByText("できれば家で暮らしたいかな"),
    ).not.toBeInTheDocument();
  });

  it("保存対象にしなかった候補・分類できなかった候補は、表示しない", async () => {
    await renderReady();

    expect(screen.queryByText("今回は残さないことば")).not.toBeInTheDocument();
    expect(screen.queryByText("分類できなかった候補")).not.toBeInTheDocument();
  });

  it("候補が0件でも、保存できる状態で、今回保存する内容がないと表示する", async () => {
    await renderReady({ draft_candidates: [] });

    expect(
      screen.getByText(
        "今回は「大切なことば」として保存する内容はありません。",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        "今回は「あなたの気づき」として保存する内容はありません。",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "この内容で保存" }),
    ).toBeEnabled();
  });

  it("AI会話提案は、折りたたまれていて、参考情報で、一緒に保存されることが分かる", async () => {
    await renderReady();

    const summary = screen.getByText("会話提案を見る");
    const details = summary.closest("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(
      within(details).getByText(
        /ご本人の意思や、実際に質問した内容ではありません/,
      ),
    ).toBeInTheDocument();
    expect(
      within(details).getByText(/記録と一緒に保存されます/),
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

  it("通常の遷移で、選択の名前が手元にあれば、マスタを取得し直さずに使う", async () => {
    mockUsePreparation.mockReturnValue({
      selection: {
        theme: { id: 4, name: "選択中のテーマ" },
        item: { id: 10, name: "選択中の項目" },
      },
    });

    await renderReady();

    expect(screen.getByText("選択中のテーマ")).toBeVisible();
    expect(screen.getByText("選択中の項目")).toBeVisible();
    expect(findLabelsMock).not.toHaveBeenCalled();
  });

  it("再開・再読み込みで選択が消えていれば、項目IDからテーマ・小項目の名前を復元する", async () => {
    await renderReady();

    expect(findLabelsMock).toHaveBeenCalledWith(10, "test-token");
  });

  it("手元の選択が、途中会話の項目と違う場合は、手元の名前を使わず復元する", async () => {
    mockUsePreparation.mockReturnValue({
      selection: {
        theme: { id: 4, name: "別のテーマ" },
        item: { id: 99, name: "別の項目" },
      },
    });

    await renderReady();

    expect(findLabelsMock).toHaveBeenCalledWith(10, "test-token");
    expect(screen.queryByText("別の項目")).not.toBeInTheDocument();
  });

  it.each([
    ["途中会話がない", null],
    [
      "最終確認(confirmation)の段階ではない",
      { ...session, current_stage: "review" as const },
    ],
    ["別の本人の途中会話", { ...session, person_id: "other" }],
  ])(
    "%sときは、保存の操作を出さず、ホームへの案内を表示する",
    async (_name, value) => {
      setAuth("signedIn");
      fetchSessionMock.mockResolvedValue(value);

      render(<FinalConfirmation />);

      expect(
        await screen.findByText("最終確認できる会話がありません"),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "この内容で保存" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "ホームへ戻る" }),
      ).toHaveAttribute("href", "/home");
    },
  );

  it.each([
    ["候補が未生成(null)", { draft_candidates: null }],
    [
      "保存対象に分類が未確定の候補が残っている",
      { draft_candidates: [candidate("d9", "未確定", "uncertain", true)] },
    ],
    ["振り返り原文がない", { conversation_note: null }],
    ["振り返り原文が空白のみ", { conversation_note: "  \n " }],
  ])("%sときは、保存の操作を出さない", async (_name, overrides) => {
    setAuth("signedIn");
    fetchSessionMock.mockResolvedValue({ ...session, ...overrides });

    render(<FinalConfirmation />);

    expect(
      await screen.findByText("保存する内容を確認できませんでした"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "この内容で保存" }),
    ).not.toBeInTheDocument();
  });

  it("取得に失敗したら、エラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    fetchSessionMock.mockRejectedValueOnce(new Error("network"));
    fetchSessionMock.mockResolvedValueOnce(session);

    render(<FinalConfirmation />);

    expect(
      await screen.findByText("最終確認を開けませんでした"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(
      await screen.findByRole("heading", { name: "今回の会話" }),
    ).toBeInTheDocument();
    expect(fetchSessionMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "%s %sで本文を取得できないときは、通信失敗と区別してホームを案内する",
    async (status, code) => {
      setAuth("signedIn");
      fetchSessionMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );

      render(<FinalConfirmation />);

      expect(
        await screen.findByText("現在、この方の会話を開けません"),
      ).toBeInTheDocument();
      // 「しばらく待つ」を表す、砂時計のイラスト(飾り)を表示する
      expect(
        document.querySelector('svg[data-illustration="hourglass"]'),
      ).toHaveAttribute("aria-hidden", "true");
      expect(
        screen.queryByRole("button", { name: "もう一度試す" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "ホームへ戻る" }),
      ).toHaveAttribute("href", "/home");
    },
  );

  it("本人が切り替わったら、新しい本人の取得が終わるまで、前の本人の内容を表示しない", async () => {
    const { rerender } = await renderReady();

    fetchSessionMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<FinalConfirmation />);

    expect(
      screen.queryByRole("heading", { name: "今回の会話" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});

describe("FinalConfirmation(UI-014)の正式保存", () => {
  it("「この内容で保存」で正式保存を送り、成功したら結果を渡して、保存完了画面へ移動する", async () => {
    completeMock.mockResolvedValue(completed);
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/conversation/complete"),
    );
    expect(completeMock).toHaveBeenCalledExactlyOnceWith("test-token", "s1");
    expect(markCompletedMock).toHaveBeenCalledWith("r1");
  });

  it("保存の送信中は、連打しても、1回しか送らず、他の操作もできない", async () => {
    const pending = deferred<typeof completed>();
    completeMock.mockReturnValue(pending.promise);
    await renderReady();

    const save = screen.getByRole("button", { name: "この内容で保存" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(completeMock).toHaveBeenCalledTimes(1));

    expect(
      screen.getByRole("button", { name: "保存しています…" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "修正する" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "あとで再開する" }),
    ).toBeDisabled();
    await act(async () => pending.resolve(completed));
    expect(completeMock).toHaveBeenCalledTimes(1);
  });

  it("保存の結果が分からないときは、成功とも失敗とも断定せず、同じ操作で、もう一度保存できる", async () => {
    completeMock.mockRejectedValueOnce(new Error("network"));
    completeMock.mockResolvedValueOnce(completed);
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));

    expect(
      await screen.findByText("保存結果を確認できませんでした"),
    ).toBeVisible();
    expect(screen.getByText(/二重に保存されることはありません/)).toBeVisible();
    // 保存されていないとも、保存されたとも言わない
    expect(screen.queryByText(/保存されていません/)).not.toBeInTheDocument();
    expect(screen.queryByText(/保存が完了/)).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
    // 画面の内容は、そのまま表示されている
    expect(
      screen.getByRole("heading", { name: "大切なことば" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "もう一度保存" }));

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/conversation/complete"),
    );
    expect(completeMock).toHaveBeenCalledTimes(2);
    expect(markCompletedMock).toHaveBeenCalledWith("r1");
  });

  it("以前に保存した記録が取消済み(409 RECORD_INVALIDATED)なら、完了画面へ進まず、取消済みを案内する", async () => {
    completeMock.mockRejectedValue(
      new ApiError(409, "RECORD_INVALIDATED", "取消済み", null, null),
    );
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));

    expect(
      await screen.findByText("この記録は取り消されています"),
    ).toBeVisible();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(markCompletedMock).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "記録一覧へ" })).toHaveAttribute(
      "href",
      "/records",
    );
    // 取消を解除する・再保存する操作は出さない
    expect(
      screen.queryByRole("button", { name: /保存/ }),
    ).not.toBeInTheDocument();
  });

  it.each([
    [409, "INVALID_STAGE", "最終確認の段階ではありません"],
    [422, "VALIDATION_ERROR", "保存できない内容があります"],
    [404, "NOT_FOUND", "途中の会話が見つかりません"],
    [403, "ACCESS_DENIED", "この会話は保存できません"],
  ])(
    "%s %sのときは、完了画面へ進まず、案内を表示し、同じ内容の再送は勧めない",
    async (status, code, title) => {
      completeMock.mockRejectedValue(
        new ApiError(status, code, "失敗", null, null),
      );
      await renderReady();

      fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));

      expect(await screen.findByText(title)).toBeVisible();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: /保存/ }),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "正式保存が%s %sで拒否されたら、結果不明と区別して再送しない",
    async (status, code) => {
      completeMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );
      await renderReady();

      fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: /保存/ }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "修正する" })).toBeDisabled();
      expect(
        screen.getByRole("button", { name: "あとで再開する" }),
      ).toBeEnabled();
      expect(completeMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
    },
  );

  it("500のときは、結果が分からない扱いで、もう一度保存できる", async () => {
    completeMock.mockRejectedValue(
      new ApiError(500, "INTERNAL_SERVER_ERROR", "失敗", null, null),
    );
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));

    expect(
      await screen.findByText("保存結果を確認できませんでした"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "もう一度保存" })).toBeEnabled();
  });

  it("保存の応答を待つ間に画面を離れたら、応答後に完了画面へ移動しない", async () => {
    const pending = deferred<typeof completed>();
    completeMock.mockReturnValue(pending.promise);
    const view = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));
    await waitFor(() => expect(completeMock).toHaveBeenCalledTimes(1));

    view.unmount();
    await act(async () => pending.resolve(completed));

    expect(replaceMock).not.toHaveBeenCalled();
    expect(markCompletedMock).not.toHaveBeenCalled();
  });

  it("保存の応答を待つ間に本人が変わったら、応答後に完了画面へ移動しない", async () => {
    const pending = deferred<typeof completed>();
    completeMock.mockReturnValue(pending.promise);
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));
    await waitFor(() => expect(completeMock).toHaveBeenCalledTimes(1));

    fetchSessionMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<FinalConfirmation />);
    await act(async () => pending.resolve(completed));

    expect(replaceMock).not.toHaveBeenCalled();
    expect(markCompletedMock).not.toHaveBeenCalled();
  });

  it("本人A→B→Aと切り替えて元の本人へ戻っても、前の保存失敗の案内は再表示されない", async () => {
    completeMock.mockRejectedValue(new Error("network"));
    const { rerender } = await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "この内容で保存" }));
    await screen.findByText("保存結果を確認できませんでした");

    fetchSessionMock.mockResolvedValue({ ...session, person_id: "p2" });
    mockUseSelectedPerson.mockReturnValue("p2");
    rerender(<FinalConfirmation />);
    await screen.findByRole("button", { name: "この内容で保存" });

    fetchSessionMock.mockResolvedValue(session);
    mockUseSelectedPerson.mockReturnValue("p1");
    rerender(<FinalConfirmation />);

    expect(
      await screen.findByRole("button", { name: "この内容で保存" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("保存結果を確認できませんでした"),
    ).not.toBeInTheDocument();
  });
});

describe("FinalConfirmation(UI-014)の修正・あとで再開する", () => {
  it("「修正する」では、stageをreviewへ戻してから、UI-013へ移動する", async () => {
    updateStageMock.mockResolvedValue({
      id: "s1",
      current_stage: "review",
      updated_at: "2026-10-11T11:00:00+09:00",
    });
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "修正する" }));

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/conversation/review"),
    );
    expect(updateStageMock).toHaveBeenCalledExactlyOnceWith(
      "test-token",
      "s1",
      "review",
    );
    expect(completeMock).not.toHaveBeenCalled();
  });

  it("stageを戻せなかったら、UI-013へ移動せず、案内を表示して、この画面に留まる", async () => {
    updateStageMock.mockRejectedValue(new Error("network"));
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "修正する" }));

    expect(
      await screen.findByText("修正の画面へ戻れませんでした"),
    ).toBeVisible();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "この内容で保存" }),
    ).toBeEnabled();
  });

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "修正へのstage更新が%s %sで拒否されたら、利用制限を案内して再送しない",
    async (status, code) => {
      updateStageMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );
      await renderReady();

      fireEvent.click(screen.getByRole("button", { name: "修正する" }));

      expect(
        await screen.findByText("現在、この方の会話を修正できません"),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "修正する" })).toBeDisabled();
      expect(
        screen.queryByRole("button", { name: "この内容で保存" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "あとで再開する" }),
      ).toBeEnabled();
      expect(updateStageMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
    },
  );

  it("「あとで再開する」では、APIを呼ばず、stageを変えずに、ホームへ戻る", async () => {
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    expect(pushMock).toHaveBeenCalledWith("/home");
    expect(updateStageMock).not.toHaveBeenCalled();
    expect(completeMock).not.toHaveBeenCalled();
  });
});
