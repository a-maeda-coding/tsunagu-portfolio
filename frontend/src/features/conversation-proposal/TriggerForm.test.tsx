import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createConversationSession,
  fetchConversationSession,
  fetchConversationSessionSummary,
} from "@/features/conversation-session/api";
import { ApiError } from "@/lib/api-client";
import type { ConversationSession } from "@/types/api/conversation-sessions";

import { TriggerForm } from "./TriggerForm";

const {
  mockUseConversationPreparation,
  mockToProposalSelection,
  mockGetTriggerBackTarget,
  mockUseSelectedPerson,
  pushMock,
  replaceMock,
  resetSelectionMock,
} = vi.hoisted(() => ({
  mockUseConversationPreparation: vi.fn(),
  mockToProposalSelection: vi.fn(),
  mockGetTriggerBackTarget: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  resetSelectionMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => ({ getIdToken }),
}));

vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
}));

vi.mock("@/features/conversation-preparation", () => ({
  useConversationPreparation: () => mockUseConversationPreparation(),
  toProposalSelection: (selection: unknown) =>
    mockToProposalSelection(selection),
  getTriggerBackTarget: (selection: unknown) =>
    mockGetTriggerBackTarget(selection),
}));

vi.mock("@/features/conversation-session/api", () => ({
  createConversationSession: vi.fn(),
  fetchConversationSession: vi.fn(),
  fetchConversationSessionSummary: vi.fn(),
}));

const setPendingProposalMock = vi.fn();
vi.mock("./pending-proposal", () => ({
  setPendingProposal: (value: unknown) => setPendingProposalMock(value),
}));

const createConversationSessionMock = vi.mocked(createConversationSession);
const fetchConversationSessionMock = vi.mocked(fetchConversationSession);
const fetchConversationSessionSummaryMock = vi.mocked(
  fetchConversationSessionSummary,
);

const SELECTION = { any: "value" };

function setReady() {
  mockUseSelectedPerson.mockReturnValue("person-1");
  mockUseConversationPreparation.mockReturnValue({
    selection: SELECTION,
    resetSelection: resetSelectionMock,
  });
  mockToProposalSelection.mockReturnValue({
    selected_item_id: 10,
    selected_past_record_id: null,
  });
  mockGetTriggerBackTarget.mockReturnValue("items");
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSelectionMock.mockReset();
  fetchConversationSessionSummaryMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TriggerForm", () => {
  it("選択が未完了のときはテーマ選択へ戻す", () => {
    mockUseSelectedPerson.mockReturnValue("person-1");
    mockUseConversationPreparation.mockReturnValue({
      selection: null,
      resetSelection: resetSelectionMock,
    });
    mockToProposalSelection.mockReturnValue(null);

    render(<TriggerForm />);

    expect(replaceMock).toHaveBeenCalledWith("/conversation/theme");
  });

  it("本人が未選択のときはホームへ戻す", () => {
    mockUseSelectedPerson.mockReturnValue(null);
    mockUseConversationPreparation.mockReturnValue({
      selection: null,
      resetSelection: resetSelectionMock,
    });
    mockToProposalSelection.mockReturnValue(null);

    render(<TriggerForm />);

    expect(replaceMock).toHaveBeenCalledWith("/home");
  });

  it("ことばを書くことを表す、ノートのイラストを、飾りとして表示する", () => {
    setReady();
    render(<TriggerForm />);

    expect(
      document.querySelector('svg[data-illustration="book"]'),
    ).toHaveAttribute("aria-hidden", "true");
  });

  it("入力した文字数を表示する", () => {
    setReady();
    render(<TriggerForm />);

    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "最近どうしていますか" },
    });

    expect(screen.getByText("10 / 200文字")).toBeInTheDocument();
  });

  it("送信成功後、提案画面へ進む前にテーマ画面へ戻さない", async () => {
    setReady();
    resetSelectionMock.mockImplementation(() => {
      mockToProposalSelection.mockReturnValue(null);
    });
    const created = {
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは",
      follow_up_phrases: [],
      current_stage: "proposal" as const,
    };
    createConversationSessionMock.mockResolvedValue(created);

    const { rerender } = render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "きっかけ本文" },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(createConversationSessionMock).toHaveBeenCalledWith(
        "test-token",
        "person-1",
        {
          selected_item_id: 10,
          selected_past_record_id: null,
          trigger: "きっかけ本文",
        },
      );
    });
    expect(setPendingProposalMock).toHaveBeenCalledWith(created);
    expect(pushMock).toHaveBeenCalledWith("/conversation/proposal");
    rerender(<TriggerForm />);
    expect(replaceMock).not.toHaveBeenCalledWith("/conversation/theme");
  });

  it("空白のみのきっかけはnullとして送信する", async () => {
    setReady();
    createConversationSessionMock.mockResolvedValue({
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは",
      follow_up_phrases: [],
      current_stage: "proposal",
    });

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(createConversationSessionMock).toHaveBeenCalledWith(
        "test-token",
        "person-1",
        expect.objectContaining({ trigger: null }),
      );
    });
  });

  it("戻るでgetTriggerBackTargetの戻り先へ遷移する(pastWords)", () => {
    setReady();
    mockGetTriggerBackTarget.mockReturnValue("pastWords");

    render(<TriggerForm />);
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));

    expect(pushMock).toHaveBeenCalledWith("/conversation/past-words");
  });

  it("戻るでgetTriggerBackTargetの戻り先へ遷移する(items)", () => {
    setReady();
    mockGetTriggerBackTarget.mockReturnValue("items");

    render(<TriggerForm />);
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));

    expect(pushMock).toHaveBeenCalledWith("/conversation/items");
  });

  it("進むは主要操作(塗りつぶし)、戻るは補助操作(枠線)として区別する", () => {
    setReady();

    render(<TriggerForm />);

    const next = screen.getByRole("button", { name: "進む" });
    const back = screen.getByRole("button", { name: "戻る" });
    expect(next).toHaveClass("bg-primary");
    expect(next).not.toHaveClass("border-2");
    expect(back).toHaveClass("border-2", "bg-surface");
    expect(back).not.toHaveClass("bg-primary");
  });

  it("429のとき、待機時間を表示し入力を保持し、進むを無効化する", async () => {
    setReady();
    createConversationSessionMock.mockRejectedValue(
      new ApiError(429, "RATE_LIMIT_EXCEEDED", "制限", null, 30),
    );

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "保持される内容" },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(screen.getByText(/30秒ほどお待ちください/)).toBeInTheDocument();
    });
    expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
      "保持される内容",
    );
    expect(
      screen.getByRole("button", { name: "少し待ってから再試行できます" }),
    ).toBeDisabled();
  });

  it("429でRetry-Afterが無いとき、入力を保持したまま手動で再試行できる", async () => {
    setReady();
    createConversationSessionMock.mockRejectedValue(
      new ApiError(429, "RATE_LIMIT_EXCEEDED", "制限", null, null),
    );

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "保持される内容" },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(
        screen.getByText(/少し時間をおいてからもう一度お試しください/),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
      "保持される内容",
    );
    // Retry-Afterが無いため、無期限に無効化せず手動で再試行できる
    expect(screen.getByRole("button", { name: "進む" })).not.toBeDisabled();
  });

  it("200文字を超える入力を自動で切り詰めず、送信を止める", () => {
    setReady();
    const longText = "あ".repeat(201);

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: longText },
    });

    expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(longText);
    expect(screen.getByText("201 / 200文字")).toBeInTheDocument();
    expect(screen.getByText("文字数を確認してください")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "進む" })).toBeDisabled();
  });

  it("200文字ちょうどなら送信できる", async () => {
    setReady();
    const exactText = "あ".repeat(200);
    createConversationSessionMock.mockResolvedValue({
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは",
      follow_up_phrases: [],
      current_stage: "proposal",
    });

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: exactText },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(createConversationSessionMock).toHaveBeenCalled();
    });
  });

  it("AI_PROPOSAL_FAILEDのとき、入力を保持してエラーを表示する", async () => {
    setReady();
    createConversationSessionMock.mockRejectedValue(
      new ApiError(502, "AI_PROPOSAL_FAILED", "失敗", null, null),
    );

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "保持される内容" },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(
        screen.getByText("提案を生成できませんでした"),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
      "保持される内容",
    );
  });

  it.each([
    [403, "FAMILY_PLAN_REQUIRED"],
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
  ])(
    "%s %sのとき、入力と戻る操作を保持して利用状況の確認を案内する",
    async (status, code) => {
      setReady();
      createConversationSessionMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );

      render(<TriggerForm />);
      fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
        target: { value: "保持される内容" },
      });
      fireEvent.click(screen.getByRole("button", { name: "進む" }));

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
        "保持される内容",
      );
      expect(screen.getByRole("button", { name: "進む" })).toBeDisabled();
      expect(pushMock).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
        target: { value: "編集後も保持される内容" },
      });
      expect(
        screen.getByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
        "編集後も保持される内容",
      );
      expect(screen.getByRole("button", { name: "進む" })).toBeDisabled();
      expect(createConversationSessionMock).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "戻る" }));
      expect(pushMock).toHaveBeenCalledWith("/conversation/items");
    },
  );

  it("CONVERSATION_SESSION_EXISTSから復旧してもテーマ画面へ戻さない", async () => {
    setReady();
    resetSelectionMock.mockImplementation(() => {
      mockToProposalSelection.mockReturnValue(null);
    });
    createConversationSessionMock.mockRejectedValue(
      new ApiError(409, "CONVERSATION_SESSION_EXISTS", "既存", null, null),
    );
    const session: ConversationSession = {
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは",
      follow_up_phrases: [],
      conversation_note: null,
      draft_candidates: null,
      current_stage: "proposal",
      created_at: "2026-10-03T10:00:00+09:00",
      updated_at: "2026-10-03T10:00:00+09:00",
    };
    fetchConversationSessionSummaryMock.mockResolvedValue({
      has_session: true,
      session_id: "s1",
      current_stage: "proposal",
      updated_at: "2026-10-03T10:00:00+09:00",
      recording_access: "allowed",
    });
    fetchConversationSessionMock.mockResolvedValue(session);

    const { rerender } = render(<TriggerForm />);
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/conversation/proposal");
    });
    expect(setPendingProposalMock).toHaveBeenCalledWith(session);
    rerender(<TriggerForm />);
    expect(replaceMock).not.toHaveBeenCalledWith("/conversation/theme");
  });

  it("通信結果不明(status 0)のとき、途中会話が無ければ再試行可能にする", async () => {
    setReady();
    createConversationSessionMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
    );
    fetchConversationSessionSummaryMock.mockResolvedValue({
      has_session: false,
      session_id: null,
      current_stage: null,
      updated_at: null,
      recording_access: "allowed",
    });

    render(<TriggerForm />);
    fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
      target: { value: "保持される内容" },
    });
    fireEvent.click(screen.getByRole("button", { name: "進む" }));

    await waitFor(() => {
      expect(screen.getByText("通信に失敗しました")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
      "保持される内容",
    );
  });

  it.each(["select_free_person", "family_plan_required"] as const)(
    "通信結果不明のsummaryが%sなら、本文を取得せず利用制限として扱う",
    async (recordingAccess) => {
      setReady();
      createConversationSessionMock.mockRejectedValue(
        new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
      );
      fetchConversationSessionSummaryMock.mockResolvedValue({
        has_session: true,
        session_id: "s1",
        current_stage: "proposal",
        updated_at: "2026-10-03T10:00:00+09:00",
        recording_access: recordingAccess,
      });

      render(<TriggerForm />);
      fireEvent.change(screen.getByLabelText("今回のきっかけ(任意)"), {
        target: { value: "保持される内容" },
      });
      fireEvent.click(screen.getByRole("button", { name: "進む" }));

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "進む" })).toBeDisabled();
      expect(fetchConversationSessionMock).not.toHaveBeenCalled();
      expect(screen.getByLabelText("今回のきっかけ(任意)")).toHaveValue(
        "保持される内容",
      );
    },
  );
});
