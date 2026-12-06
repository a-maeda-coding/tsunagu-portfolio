import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setPendingReflection } from "@/features/conversation-session";
import {
  fetchConversationSession,
  fetchConversationSessionSummary,
  updateConversationSessionStage,
} from "@/features/conversation-session/api";
import { ApiError } from "@/lib/api-client";
import type { ConversationSession } from "@/types/api/conversation-sessions";

import { ProposalView } from "./ProposalView";

const { mockUseSelectedPerson, pushMock, replaceMock } = vi.hoisted(() => ({
  mockUseSelectedPerson: vi.fn(),
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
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

vi.mock("@/features/conversation-session/api", () => ({
  fetchConversationSession: vi.fn(),
  fetchConversationSessionSummary: vi.fn(),
  updateConversationSessionStage: vi.fn(),
}));
vi.mock("@/features/conversation-session", () => ({
  setPendingReflection: vi.fn(),
}));

const setPendingReflectionMock = vi.mocked(setPendingReflection);
const fetchConversationSessionMock = vi.mocked(fetchConversationSession);
const fetchConversationSessionSummaryMock = vi.mocked(
  fetchConversationSessionSummary,
);
const updateConversationSessionStageMock = vi.mocked(
  updateConversationSessionStage,
);

const takePendingProposalMock = vi.fn();
vi.mock("./pending-proposal", () => ({
  takePendingProposal: () => takePendingProposalMock(),
}));

const proposalSession: ConversationSession = {
  id: "s1",
  person_id: "person-1",
  selected_item_id: 10,
  opening_phrase: "こんにちは、調子はどうですか？",
  follow_up_phrases: ["次に話してみたいこと"],
  conversation_note: null,
  draft_candidates: null,
  current_stage: "proposal",
  created_at: "2026-10-03T10:00:00+09:00",
  updated_at: "2026-10-03T10:00:00+09:00",
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchConversationSessionMock.mockReset();
  fetchConversationSessionSummaryMock.mockReset();
  updateConversationSessionStageMock.mockReset();
  setPendingReflectionMock.mockReset();
  mockUseSelectedPerson.mockReturnValue("person-1");
  // 既定では受け渡しなし(GET経由の既存テストを変えないため)
  takePendingProposalMock.mockReturnValue(null);
});

describe("ProposalView", () => {
  it("本人が未選択のときはホームへ戻す", () => {
    mockUseSelectedPerson.mockReturnValue(null);

    render(<ProposalView />);

    expect(replaceMock).toHaveBeenCalledWith("/home");
  });

  it("途中会話がなければエラーを表示し、もう一度試すで再取得する", async () => {
    fetchConversationSessionMock.mockResolvedValueOnce(null);
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("会話提案を取得できませんでした"),
      ).toBeInTheDocument();
    });

    fetchConversationSessionMock.mockResolvedValueOnce(proposalSession);
    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    expect(fetchConversationSessionMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [403, "FAMILY_PLAN_REQUIRED"],
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
  ])(
    "途中会話の取得が利用制限(%s %s)なら通信エラーと区別する",
    async (status, code) => {
      fetchConversationSessionMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );

      render(<ProposalView />);

      expect(
        await screen.findByText(
          "現在、この方の会話を保存できません。ホームに戻り、ご利用状況をご確認ください。",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "もう一度試す" }),
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
      expect(pushMock).toHaveBeenCalledWith("/home");
    },
  );

  it("current_stageがreflectionなら振り返り画面へ進める", async () => {
    fetchConversationSessionMock.mockResolvedValue({
      ...proposalSession,
      current_stage: "reflection",
    });

    render(<ProposalView />);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/conversation/reflection");
    });
  });

  it("current_stageがreview等なら、この画面では扱わずホームへ戻す", async () => {
    fetchConversationSessionMock.mockResolvedValue({
      ...proposalSession,
      current_stage: "review",
    });

    render(<ProposalView />);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/home");
    });
  });

  it("提案内容と固定の注意文を表示する", async () => {
    fetchConversationSessionMock.mockResolvedValue(proposalSession);

    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("次に話してみたいこと")).toBeInTheDocument();
    expect(
      screen.getByText(
        "話しにくそうなときは、無理に質問を重ねなくて大丈夫です。",
      ),
    ).toBeInTheDocument();
  });

  it("follow_up_phrasesが空のときは次の一歩を表示しない", async () => {
    fetchConversationSessionMock.mockResolvedValue({
      ...proposalSession,
      follow_up_phrases: [],
    });

    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText("次の一歩")).not.toBeInTheDocument();
  });

  it("あとで再開するはAPIを呼ばずホームへ戻る", async () => {
    fetchConversationSessionMock.mockResolvedValue(proposalSession);
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    expect(updateConversationSessionStageMock).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith("/home");
  });

  it("あとで再開するは補助操作(枠線)、振り返るは主要操作(塗りつぶし)として区別する", async () => {
    fetchConversationSessionMock.mockResolvedValue(proposalSession);
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });

    const later = screen.getByRole("button", { name: "あとで再開する" });
    expect(later).toHaveClass("border-2", "bg-surface");
    expect(later).not.toHaveClass("bg-primary");

    const reflect = screen.getByRole("button", { name: "振り返る" });
    expect(reflect).toHaveClass("bg-primary");
    expect(reflect).not.toHaveClass("border-2");
  });

  it("振り返るでstageを更新し、振り返り画面へ進む", async () => {
    fetchConversationSessionMock.mockResolvedValue(proposalSession);
    updateConversationSessionStageMock.mockResolvedValue({
      id: "s1",
      current_stage: "reflection",
      updated_at: "2026-10-03T11:00:00+09:00",
    });
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

    await waitFor(() => {
      expect(updateConversationSessionStageMock).toHaveBeenCalledWith(
        "test-token",
        "s1",
        "reflection",
      );
    });
    expect(pushMock).toHaveBeenCalledWith("/conversation/reflection");
    expect(setPendingReflectionMock).toHaveBeenCalledWith({
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは、調子はどうですか？",
      follow_up_phrases: ["次に話してみたいこと"],
      conversation_note: null,
      current_stage: "reflection",
    });
  });

  it("stage更新に失敗したら、提案内容を保持したままエラーを表示する", async () => {
    fetchConversationSessionMock.mockResolvedValue(proposalSession);
    updateConversationSessionStageMock.mockRejectedValue(new Error("失敗"));
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

    await waitFor(() => {
      expect(
        screen.getByText("振り返りへ進めませんでした"),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText("こんにちは、調子はどうですか？"),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/reflection");
    expect(setPendingReflectionMock).not.toHaveBeenCalled();
  });

  it.each([
    [403, "FAMILY_PLAN_REQUIRED"],
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
  ])(
    "stage更新が利用制限(%s %s)なら入力中の利用制限文言を表示する",
    async (status, code) => {
      fetchConversationSessionMock.mockResolvedValue(proposalSession);
      updateConversationSessionStageMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );
      render(<ProposalView />);

      await screen.findByText("こんにちは、調子はどうですか？");
      fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

      expect(
        await screen.findByText(
          "現在、この方の会話を保存できません。ホームに戻り、ご利用状況をご確認ください。",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "振り返る" })).toBeDisabled();
      expect(pushMock).not.toHaveBeenCalledWith("/conversation/reflection");
    },
  );

  it("UI-010から受け渡された提案があれば、GETをやり直さず表示する(画面設計6.11)", async () => {
    takePendingProposalMock.mockReturnValue({
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは、調子はどうですか？",
      follow_up_phrases: ["次に話してみたいこと"],
      current_stage: "proposal",
    });

    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    expect(fetchConversationSessionMock).not.toHaveBeenCalled();
  });

  it("受け渡された提案があれば、GETが失敗する状況でも表示できる", async () => {
    takePendingProposalMock.mockReturnValue({
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "こんにちは、調子はどうですか？",
      follow_up_phrases: [],
      current_stage: "proposal",
    });
    fetchConversationSessionMock.mockRejectedValue(new Error("GET失敗"));

    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
  });

  it("受け渡された提案のperson_idが選択中の本人と異なる場合は破棄し、GETで取得し直す", async () => {
    // 生成中にperson-1からperson-2へ切り替わり、person-1宛の提案が届いた想定
    mockUseSelectedPerson.mockReturnValue("person-2");
    takePendingProposalMock.mockReturnValue({
      id: "s1",
      person_id: "person-1",
      selected_item_id: 10,
      opening_phrase: "person-1宛の提案(表示してはいけない)",
      follow_up_phrases: [],
      current_stage: "proposal",
    });
    fetchConversationSessionMock.mockResolvedValue({
      ...proposalSession,
      person_id: "person-2",
      opening_phrase: "person-2宛の提案",
    });

    render(<ProposalView />);

    await waitFor(() => {
      expect(screen.getByText("person-2宛の提案")).toBeInTheDocument();
    });
    expect(
      screen.queryByText("person-1宛の提案(表示してはいけない)"),
    ).not.toBeInTheDocument();
    expect(fetchConversationSessionMock).toHaveBeenCalledWith(
      "test-token",
      "person-2",
    );
  });

  it("振り返るでResponse未受信(status 0)のとき、summaryで確認しreflectionなら進める", async () => {
    fetchConversationSessionMock.mockResolvedValueOnce(proposalSession);
    updateConversationSessionStageMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
    );
    fetchConversationSessionSummaryMock.mockResolvedValue({
      has_session: true,
      session_id: "s1",
      current_stage: "reflection",
      updated_at: "2026-10-03T11:00:00+09:00",
      recording_access: "allowed",
    });
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/conversation/reflection");
    });
    expect(setPendingReflectionMock).not.toHaveBeenCalled();
  });

  it("振り返るで409(INVALID_STAGE_TRANSITION)のとき、summaryで確認しreflectionなら進める", async () => {
    fetchConversationSessionMock.mockResolvedValueOnce(proposalSession);
    updateConversationSessionStageMock.mockRejectedValue(
      new ApiError(409, "INVALID_STAGE_TRANSITION", "競合", null, null),
    );
    fetchConversationSessionSummaryMock.mockResolvedValue({
      has_session: true,
      session_id: "s1",
      current_stage: "reflection",
      updated_at: "2026-10-03T11:00:00+09:00",
      recording_access: "allowed",
    });
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/conversation/reflection");
    });
    expect(setPendingReflectionMock).not.toHaveBeenCalled();
  });

  it("振り返るでResponse未受信のとき、summaryで確認してもproposalのままなら失敗表示にする", async () => {
    fetchConversationSessionMock.mockResolvedValueOnce(proposalSession);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      has_session: true,
      session_id: "s1",
      current_stage: "proposal",
      updated_at: "2026-10-03T10:00:00+09:00",
      recording_access: "allowed",
    });
    updateConversationSessionStageMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
    );
    fetchConversationSessionMock.mockResolvedValueOnce(proposalSession);
    render(<ProposalView />);

    await waitFor(() => {
      expect(
        screen.getByText("こんにちは、調子はどうですか？"),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

    await waitFor(() => {
      expect(
        screen.getByText("振り返りへ進めませんでした"),
      ).toBeInTheDocument();
    });
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/reflection");
  });

  it.each(["select_free_person", "family_plan_required"] as const)(
    "振り返るの結果不明時にsummaryが%sなら、利用制限として再実行を止める",
    async (recordingAccess) => {
      fetchConversationSessionMock.mockResolvedValue(proposalSession);
      updateConversationSessionStageMock.mockRejectedValue(
        new ApiError(0, "NETWORK_ERROR", "通信失敗", null, null),
      );
      fetchConversationSessionSummaryMock.mockResolvedValue({
        has_session: true,
        session_id: "s1",
        current_stage: "reflection",
        updated_at: "2026-10-03T11:00:00+09:00",
        recording_access: recordingAccess,
      });
      render(<ProposalView />);

      await screen.findByText("こんにちは、調子はどうですか？");
      fireEvent.click(screen.getByRole("button", { name: "振り返る" }));

      expect(
        await screen.findByText(
          "現在、この方の会話を保存できません。ホームに戻り、ご利用状況をご確認ください。",
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "振り返る" })).toBeDisabled();
      expect(pushMock).not.toHaveBeenCalledWith("/conversation/reflection");
    },
  );
});
