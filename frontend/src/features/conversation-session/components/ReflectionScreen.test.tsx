import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { ConversationSession } from "@/types/api/conversation-sessions";

import {
  fetchConversationSession,
  fetchConversationSessionSummary,
  organizeConversationSession,
  saveConversationReflection,
} from "../api";
import { takePendingReflection } from "../pending-reflection";
import { ReflectionScreen } from "./ReflectionScreen";

const {
  mockUseAuth,
  mockUseSelectedPerson,
  mockUsePreparation,
  push,
  replace,
} = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  mockUsePreparation: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));
vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));
vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
}));
vi.mock("@/features/conversation-preparation", () => ({
  useConversationPreparation: () => mockUsePreparation(),
  getAcpThemes: vi.fn().mockResolvedValue({
    themes: [{ id: 1, code: "theme_1", name: "大切なこと", sort_order: 1 }],
  }),
  getAcpThemeItems: vi.fn().mockResolvedValue({
    theme: { id: 1, code: "theme_1", name: "大切なこと" },
    items: [
      {
        id: 10,
        code: "theme_1_item_1",
        name: "日々の過ごし方",
        item_type: "subtopic",
        sort_order: 1,
      },
    ],
  }),
}));
vi.mock("../api", () => ({
  fetchConversationSession: vi.fn(),
  fetchConversationSessionSummary: vi.fn(),
  organizeConversationSession: vi.fn(),
  saveConversationReflection: vi.fn(),
}));
vi.mock("../pending-reflection", () => ({
  takePendingReflection: vi.fn(),
}));

const takePendingReflectionMock = vi.mocked(takePendingReflection);
const fetchMock = vi.mocked(fetchConversationSession);
const fetchSummaryMock = vi.mocked(fetchConversationSessionSummary);
const organizeMock = vi.mocked(organizeConversationSession);
const saveMock = vi.mocked(saveConversationReflection);
const getIdToken = vi.fn().mockResolvedValue("test-token");

const session: ConversationSession = {
  id: "s1",
  person_id: "a",
  selected_item_id: 10,
  opening_phrase: "お散歩の話をしてみませんか",
  follow_up_phrases: ["最近楽しかったことはありますか"],
  conversation_note: "保存済みの原文",
  draft_candidates: null,
  current_stage: "reflection",
  created_at: "2026-10-01T10:00:00+09:00",
  updated_at: "2026-10-01T10:00:00+09:00",
};

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  fetchSummaryMock.mockReset();
  fetchSummaryMock.mockResolvedValue({
    has_session: true,
    session_id: "s1",
    current_stage: "reflection",
    updated_at: "2026-10-01T10:00:00+09:00",
    recording_access: "allowed",
  });
  organizeMock.mockReset();
  saveMock.mockReset();
  takePendingReflectionMock.mockReset();
  takePendingReflectionMock.mockReturnValue(null);
  mockUseSelectedPerson.mockReturnValue("a");
  mockUseAuth.mockReturnValue({
    status: "signedIn",
    user: { uid: "user-1" },
    getIdToken,
  });
  mockUsePreparation.mockReturnValue({
    selection: { theme: null, item: null },
  });
});

afterEach(() => vi.useRealTimers());

describe("ReflectionScreen", () => {
  it("409 AI_PROCESSINGでは状態確認後に手動再試行できる", async () => {
    fetchMock.mockResolvedValue(session);

    organizeMock
      .mockRejectedValueOnce(
        new ApiError(409, "AI_PROCESSING", "test", null, null),
      )
      .mockResolvedValueOnce({
        ...session,
        current_stage: "review",
        draft_candidates: [],
      });

    render(<ReflectionScreen />);

    fireEvent.click(
      await screen.findByRole("button", { name: "AIで整理する" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/別の画面などでAI整理が進行中です/),
      ).toBeInTheDocument();
    });

    const retryButton = screen.getByRole("button", {
      name: "AIで整理する",
    });

    expect(retryButton).toBeDisabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "整理状況を確認する" }));

    await waitFor(() => {
      expect(fetchSummaryMock).toHaveBeenCalledTimes(2);
      expect(retryButton).toBeEnabled();
    });

    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(organizeMock).toHaveBeenCalledTimes(2);
      expect(push).toHaveBeenCalledWith("/conversation/review");
    });
  });

  it("未ログインのときはログイン画面へ遷移する", async () => {
    mockUseAuth.mockReturnValue({
      status: "signedOut",
      user: null,
      getIdToken,
    });

    render(<ReflectionScreen />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/login");
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("本人が未選択のときはホームへ戻す", async () => {
    mockUseSelectedPerson.mockReturnValue(null);

    render(<ReflectionScreen />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/home");
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("UI-011からの通常遷移では、引き継いだ提案を使いsessionをGETし直さない", async () => {
    takePendingReflectionMock.mockReturnValue({
      id: "s1",
      person_id: "a",
      selected_item_id: 10,
      opening_phrase: "引き継いだ提案",
      follow_up_phrases: [],
      conversation_note: null,
      current_stage: "reflection",
    });
    fetchMock.mockRejectedValue(new Error("GET失敗"));

    render(<ReflectionScreen />);

    expect(await screen.findByLabelText("会話の振り返り")).toHaveValue("");
    const proposal = screen.getByText("会話提案を確認する").closest("details");
    expect(proposal).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("会話提案を確認する"));
    expect(proposal).toHaveAttribute("open");
    expect(screen.getByText("引き継いだ提案")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("引き継いだ提案が別の本人のものなら破棄し、選択中の本人のsessionをGETする", async () => {
    mockUseSelectedPerson.mockReturnValue("b");
    takePendingReflectionMock.mockReturnValue({
      id: "s1",
      person_id: "a",
      selected_item_id: 10,
      opening_phrase: "本人aの提案",
      follow_up_phrases: [],
      conversation_note: null,
      current_stage: "reflection",
    });
    fetchMock.mockResolvedValue({
      ...session,
      id: "s2",
      person_id: "b",
      opening_phrase: "本人bの提案",
      conversation_note: "本人bの原文",
    });

    render(<ReflectionScreen />);

    expect(await screen.findByLabelText("会話の振り返り")).toHaveValue(
      "本人bの原文",
    );
    fireEvent.click(screen.getByText("会話提案を確認する"));
    expect(screen.getByText("本人bの提案")).toBeInTheDocument();
    expect(screen.queryByText("本人aの提案")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("test-token", "b");
  });

  it("再開時に保存済み原文と提案を復元し、提案欄は閉じておく", async () => {
    fetchMock.mockResolvedValue(session);

    render(<ReflectionScreen />);

    expect(await screen.findByLabelText("会話の振り返り")).toHaveValue(
      "保存済みの原文",
    );
    expect(
      screen.getByText("今回のテーマ：大切なこと／日々の過ごし方"),
    ).toBeInTheDocument();
    const proposal = screen.getByText("会話提案を確認する").closest("details");
    expect(proposal).not.toHaveAttribute("open");

    fireEvent.click(screen.getByText("会話提案を確認する"));
    expect(proposal).toHaveAttribute("open");
    expect(screen.getByText("お散歩の話をしてみませんか")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("test-token", "a");
  });

  it("reflection以外のstageは振り返りとして開かない", async () => {
    fetchMock.mockResolvedValue({ ...session, current_stage: "proposal" });

    render(<ReflectionScreen />);

    await waitFor(() =>
      expect(
        screen.getByText("振り返りを開けませんでした"),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByLabelText("会話の振り返り")).not.toBeInTheDocument();
  });

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "%s %sで本文を取得できないときは、通信失敗と区別してホームを案内する",
    async (status, code) => {
      fetchMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );

      render(<ReflectionScreen />);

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
        screen.getByRole("button", { name: "ホームへ戻る" }),
      ).toBeEnabled();
    },
  );

  it("あとで再開するときは最新の原文を即時保存し、成功後にホームへ戻る", async () => {
    fetchMock.mockResolvedValue(session);
    saveMock.mockResolvedValue({
      id: "s1",
      conversation_note: "更新した原文",
      current_stage: "reflection",
    });

    render(<ReflectionScreen />);
    fireEvent.change(await screen.findByLabelText("会話の振り返り"), {
      target: { value: "更新した原文" },
    });
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/home"));
    expect(saveMock).toHaveBeenCalledWith("test-token", "s1", "更新した原文");
  });

  it("保存完了を待つ間に画面を離れたら、追送もホームへの遷移もしない", async () => {
    fetchMock.mockResolvedValue(session);
    let finishSave!: (value: {
      id: string;
      conversation_note: string;
      current_stage: "reflection";
    }) => void;
    saveMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );

    const { unmount } = render(<ReflectionScreen />);
    const input = await screen.findByLabelText("会話の振り返り");
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "先の原文" } });
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: "離脱前の追記" } });
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    unmount();
    await act(async () =>
      finishSave({
        id: "s1",
        conversation_note: "先の原文",
        current_stage: "reflection",
      }),
    );

    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it("保存に失敗したら入力を保持して画面に留まる", async () => {
    fetchMock.mockResolvedValue(session);
    saveMock.mockRejectedValueOnce(new Error("network"));

    render(<ReflectionScreen />);
    fireEvent.change(await screen.findByLabelText("会話の振り返り"), {
      target: { value: "まだ保存できていない原文" },
    });
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    expect(await screen.findByText("保存できませんでした")).toBeInTheDocument();
    expect(screen.getByLabelText("会話の振り返り")).toHaveValue(
      "まだ保存できていない原文",
    );
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", {
        name: "保存されているところまででホームへ戻る",
      }),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    const cancelledUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(cancelledUnload);
    expect(cancelledUnload.defaultPrevented).toBe(true);

    fireEvent.click(
      screen.getByRole("button", {
        name: "保存されているところまででホームへ戻る",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "保存済みの内容で戻る" }),
    );
    expect(push).toHaveBeenCalledExactlyOnceWith("/home");
    expect(saveMock).toHaveBeenCalledTimes(1);
    const allowedUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(allowedUnload);
    expect(allowedUnload.defaultPrevented).toBe(false);
  });

  it("800文字を超える入力は切り詰めず、修正を案内して画面に留まる", async () => {
    fetchMock.mockResolvedValue(session);
    render(<ReflectionScreen />);
    const note = "あ".repeat(801);
    fireEvent.change(await screen.findByLabelText("会話の振り返り"), {
      target: { value: note },
    });
    expect(
      screen.getByText("800文字以内で入力してください。"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));
    await screen.findByText("保存できませんでした");
    expect(screen.getByLabelText("会話の振り返り")).toHaveValue(note);
    expect(saveMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("入力直後の未保存表示と、保存失敗から再保存ボタンによる復旧を案内する", async () => {
    fetchMock.mockResolvedValue(session);
    saveMock.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({
      id: "s1",
      conversation_note: "追記",
      current_stage: "reflection",
    });
    render(<ReflectionScreen />);
    const input = await screen.findByLabelText("会話の振り返り");
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "追記" } });
    expect(screen.getByText("未保存の変更があります")).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(
      screen.getByText(
        "入力はこの画面に残っています。通信環境を確認して再保存してください。",
      ),
    ).toBeInTheDocument();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "再保存する" })),
    );
    expect(screen.getByText("途中まで保存しました")).toBeInTheDocument();
    expect(
      screen.queryByText("未保存の変更があります"),
    ).not.toBeInTheDocument();
    expect(saveMock).toHaveBeenCalledTimes(2);
  });

  it("利用制限で保存できない入力は画面を離れると失われることを案内する", async () => {
    fetchMock.mockResolvedValue(session);
    saveMock.mockRejectedValue(
      new ApiError(
        409,
        "FREE_PERSON_SELECTION_REQUIRED",
        "利用制限",
        null,
        null,
      ),
    );
    render(<ReflectionScreen />);
    const input = await screen.findByLabelText("会話の振り返り");
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "保存できない入力" } });
    await act(async () => vi.advanceTimersByTimeAsync(1000));

    expect(
      screen.getByText("保存できていない入力があります"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "入力はこの画面を開いている間だけ残り、画面を離れると失われます。必要な場合は、離れる前に入力内容を控えてください。ホームに戻り、ご利用状況をご確認ください。",
      ),
    ).toBeInTheDocument();
    expect(input).toHaveValue("保存できない入力");

    fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
    expect(
      screen.getByText(
        "この画面で入力した内容は保存されていません。ホームへ戻ると失われます。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "このままホームへ戻りますか？" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "入力を続ける" })).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    [404, "NOT_FOUND", "この会話が見つかりません"],
    [409, "INVALID_STAGE", "会話の状態が変わっています"],
  ] as const)(
    "%sでは入力を保持して理由を案内し、確認後に再送せずホームへ戻る",
    async (status, code, title) => {
      fetchMock.mockResolvedValue(session);
      saveMock.mockRejectedValueOnce(
        new ApiError(status, code, "test", null, null),
      );
      render(<ReflectionScreen />);
      fireEvent.change(await screen.findByLabelText("会話の振り返り"), {
        target: { value: "未保存" },
      });
      fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));
      expect(await screen.findByText(title)).toBeInTheDocument();
      expect(screen.getByLabelText("会話の振り返り")).toHaveValue("未保存");
      expect(
        screen.queryByRole("button", { name: "再保存する" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/通信環境を確認して再保存/),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
      expect(screen.getByLabelText("会話の振り返り")).toHaveValue("未保存");
      expect(push).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
      fireEvent.click(
        screen.getByRole("button", { name: "変更を破棄してホームへ戻る" }),
      );
      expect(push).toHaveBeenCalledExactlyOnceWith("/home");
      expect(saveMock).toHaveBeenCalledTimes(1);
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    },
  );
  it("AI整理が成功したら完了表示になり、二重実行できない", async () => {
    fetchMock.mockResolvedValue(session);
    organizeMock.mockResolvedValue({
      ...session,
      current_stage: "review",
      draft_candidates: [],
    });

    render(<ReflectionScreen />);

    const organizeButton = await screen.findByRole("button", {
      name: "AIで整理する",
    });

    fireEvent.click(organizeButton);

    await waitFor(() => {
      expect(organizeMock).toHaveBeenCalledWith("test-token", "s1", {
        conversation_note: "保存済みの原文",
      });
    });

    expect(
      await screen.findByRole("button", {
        name: "AI整理が完了しました",
      }),
    ).toBeDisabled();

    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/conversation/review");
  });

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "AI整理が%s %sで拒否されたら、状態照合や再送をせず入力を保持する",
    async (status, code) => {
      fetchMock.mockResolvedValue(session);
      organizeMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );

      render(<ReflectionScreen />);
      fireEvent.click(
        await screen.findByRole("button", { name: "AIで整理する" }),
      );

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("ホームに戻り、ご利用状況をご確認ください。"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/入力はこの画面を開いている間だけ残り/),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText("会話の振り返り")).toHaveValue(
        "保存済みの原文",
      );
      expect(
        screen.getByRole("button", { name: "AIで整理する" }),
      ).toBeDisabled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(organizeMock).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
      expect(push).toHaveBeenCalledExactlyOnceWith("/home");
    },
  );

  it("AI整理の通信エラー後、summaryでreviewを確認できたら再送せず遷移する", async () => {
    fetchMock.mockResolvedValue(session);
    fetchSummaryMock.mockResolvedValue({
      has_session: true,
      session_id: "s1",
      current_stage: "review",
      updated_at: "2026-10-01T10:00:00+09:00",
      recording_access: "allowed",
    });

    organizeMock.mockRejectedValueOnce(
      new ApiError(0, "NETWORK_ERROR", "test", null, null),
    );

    render(<ReflectionScreen />);

    fireEvent.click(
      await screen.findByRole("button", { name: "AIで整理する" }),
    );

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/conversation/review");
    });

    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchSummaryMock).toHaveBeenCalledTimes(1);
  });
  it("429のRetry-After待機中は再送せず、解除後に手動再試行できる", async () => {
    fetchMock.mockResolvedValue(session);

    organizeMock
      .mockRejectedValueOnce(
        new ApiError(429, "RATE_LIMIT_EXCEEDED", "test", null, 30),
      )
      .mockResolvedValueOnce({
        ...session,
        current_stage: "review",
        draft_candidates: [],
      });

    render(<ReflectionScreen />);

    const input = await screen.findByLabelText("会話の振り返り");

    vi.useFakeTimers();

    fireEvent.click(screen.getByRole("button", { name: "AIで整理する" }));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      screen.getByText(
        "リクエスト回数の上限に達しました。約30秒待ってから、もう一度実行してください。入力は保持されています。",
      ),
    ).toBeInTheDocument();

    expect(input).toHaveValue("保存済みの原文");

    const organizeButton = screen.getByRole("button", {
      name: "AIで整理する",
    });

    expect(organizeButton).toBeDisabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_000);
    });

    expect(organizeButton).toBeDisabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });

    expect(organizeButton).toBeEnabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);

    fireEvent.click(organizeButton);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(organizeMock).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledWith("/conversation/review");
  });
  it("AI整理の409エラー後にsummaryで整理済みなら完了扱いにする", async () => {
    fetchMock.mockResolvedValue(session);
    fetchSummaryMock.mockResolvedValue({
      has_session: true,
      session_id: "s1",
      current_stage: "review",
      updated_at: "2026-10-01T10:00:00+09:00",
      recording_access: "allowed",
    });

    organizeMock.mockRejectedValueOnce(
      new ApiError(409, "INVALID_STAGE", "test", null, null),
    );

    render(<ReflectionScreen />);

    fireEvent.click(
      await screen.findByRole("button", { name: "AIで整理する" }),
    );

    expect(
      await screen.findByRole("button", {
        name: "AI整理が完了しました",
      }),
    ).toBeDisabled();

    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchSummaryMock).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/conversation/review");
  });
  it("通信エラー後にreflectionを確認できたら再試行できる", async () => {
    fetchMock.mockResolvedValue(session);

    organizeMock
      .mockRejectedValueOnce(
        new ApiError(0, "NETWORK_ERROR", "test", null, null),
      )
      .mockResolvedValueOnce({
        ...session,
        current_stage: "review",
        draft_candidates: [],
      });

    render(<ReflectionScreen />);

    fireEvent.click(
      await screen.findByRole("button", { name: "AIで整理する" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "AI整理はまだ完了していません。必要に応じてもう一度実行してください。",
        ),
      ).toBeInTheDocument();
    });

    const retryButton = screen.getByRole("button", { name: "AIで整理する" });
    expect(retryButton).toBeEnabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(organizeMock).toHaveBeenCalledTimes(2);
      expect(push).toHaveBeenCalledWith("/conversation/review");
    });
  });
  it("409 CONVERSATION_NOTE_CHANGEDでは古い原文の再送を防ぐ", async () => {
    fetchMock.mockResolvedValue(session);

    organizeMock.mockRejectedValueOnce(
      new ApiError(409, "CONVERSATION_NOTE_CHANGED", "test", null, null),
    );

    render(<ReflectionScreen />);

    const input = await screen.findByLabelText("会話の振り返り");

    fireEvent.click(screen.getByRole("button", { name: "AIで整理する" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          /古い内容で上書きしないよう、ページを再読み込みして最新の内容を確認してください/,
        ),
      ).toBeInTheDocument();
    });

    expect(input).toHaveValue("保存済みの原文");

    const retryButton = screen.getByRole("button", {
      name: "AIで整理する",
    });

    expect(retryButton).toBeDisabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(retryButton);

    expect(organizeMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "整理状況を確認する" }));

    await waitFor(() => {
      expect(fetchSummaryMock).toHaveBeenCalledTimes(2);
    });

    expect(retryButton).toBeDisabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });
  it("状態確認でreflectionと判明したら手動再試行できる", async () => {
    fetchMock.mockResolvedValue(session);
    fetchSummaryMock
      .mockRejectedValueOnce(new Error("GET_FAILED"))
      .mockResolvedValueOnce({
        has_session: true,
        session_id: "s1",
        current_stage: "reflection",
        updated_at: "2026-10-01T10:00:00+09:00",
        recording_access: "allowed",
      });

    organizeMock
      .mockRejectedValueOnce(
        new ApiError(0, "NETWORK_ERROR", "test", null, null),
      )
      .mockResolvedValueOnce({
        ...session,
        current_stage: "review",
        draft_candidates: [],
      });

    render(<ReflectionScreen />);

    fireEvent.click(
      await screen.findByRole("button", { name: "AIで整理する" }),
    );

    const checkButton = await screen.findByRole("button", {
      name: "整理状況を確認する",
    });

    expect(screen.getByRole("button", { name: "AIで整理する" })).toBeDisabled();
    expect(organizeMock).toHaveBeenCalledTimes(1);

    fireEvent.click(checkButton);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "AIで整理する" }),
      ).toBeEnabled();
    });

    expect(organizeMock).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "AIで整理する" }));

    await waitFor(() => {
      expect(organizeMock).toHaveBeenCalledTimes(2);
      expect(push).toHaveBeenCalledWith("/conversation/review");
    });
  });

  it.each(["select_free_person", "family_plan_required"] as const)(
    "AI整理の結果不明時にsummaryが%sなら、利用制限として入力と途中会話を保持する",
    async (recordingAccess) => {
      fetchMock.mockResolvedValue(session);
      fetchSummaryMock.mockResolvedValue({
        has_session: true,
        session_id: "s1",
        current_stage: "review",
        updated_at: "2026-10-01T10:00:00+09:00",
        recording_access: recordingAccess,
      });
      organizeMock.mockRejectedValue(
        new ApiError(0, "NETWORK_ERROR", "test", null, null),
      );

      render(<ReflectionScreen />);
      fireEvent.click(
        await screen.findByRole("button", { name: "AIで整理する" }),
      );

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("会話の振り返り")).toHaveValue(
        "保存済みの原文",
      );
      expect(
        screen.getByRole("button", { name: "AIで整理する" }),
      ).toBeDisabled();
      expect(
        screen.queryByRole("button", { name: "整理状況を確認する" }),
      ).not.toBeInTheDocument();
      expect(organizeMock).toHaveBeenCalledTimes(1);
    },
  );
});
