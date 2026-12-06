import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  discardConversationSession,
  fetchConversationSessionSummary,
} from "@/features/conversation-session/api";
import { fetchPlan, selectFreePerson } from "@/features/payments/api";
import { ApiError } from "@/lib/api-client";
import type { ConversationSessionSummary } from "@/types/api/conversation-sessions";
import type { PlanState } from "@/types/api/payments";
import type { PersonDetail } from "@/types/api/persons";

import { fetchPerson, fetchPersons } from "../api";
import { PersonHome } from "./PersonHome";

const {
  mockUseAuth,
  mockUseSelectedPerson,
  pushMock,
  replaceMock,
  signOutMock,
  openPlanMock,
  selectPersonMock,
} = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseSelectedPerson: vi.fn(),
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  signOutMock: vi.fn(),
  openPlanMock: vi.fn(),
  selectPersonMock: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("./SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
  usePersonSelection: () => ({
    selectPerson: selectPersonMock,
    clearSelectedPerson: vi.fn(),
  }),
}));

vi.mock("@/features/payments/components/PlanNavigationProvider", () => ({
  usePlanNavigation: () => ({ openPlan: openPlanMock }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock("../api", () => ({
  fetchPerson: vi.fn(),
  fetchPersons: vi.fn(),
}));

vi.mock("@/features/payments/api", () => ({
  fetchPlan: vi.fn(),
  selectFreePerson: vi.fn(),
}));

// 「最近の大切なことば」の取得・表示は、RecentPersonWords自身のテストで確認する。
// ここでは、本人のIDを渡して表示していることだけを確認する
vi.mock("@/features/conversation-records/components/RecentPersonWords", () => ({
  RecentPersonWords: ({ personId }: { personId: string }) => (
    <div data-testid="recent-person-words">{personId}</div>
  ),
}));

vi.mock("@/features/conversation-session/api", () => ({
  fetchConversationSessionSummary: vi.fn(),
  discardConversationSession: vi.fn(),
}));

const fetchPersonMock = vi.mocked(fetchPerson);
const fetchPersonsMock = vi.mocked(fetchPersons);
const fetchPlanMock = vi.mocked(fetchPlan);
const selectFreePersonMock = vi.mocked(selectFreePerson);
const fetchConversationSessionSummaryMock = vi.mocked(
  fetchConversationSessionSummary,
);
const discardConversationSessionMock = vi.mocked(discardConversationSession);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

const person: PersonDetail = {
  id: "a",
  display_name: "花子",
  relationship: "mother",
  created_at: "2026-10-01T10:00:00+09:00",
  updated_at: "2026-10-01T10:00:00+09:00",
};

const sessionSummary: ConversationSessionSummary = {
  has_session: true,
  session_id: "s1",
  current_stage: "proposal",
  updated_at: "2026-10-01T10:00:00+09:00",
  recording_access: "allowed",
};

const noSessionSummary: ConversationSessionSummary = {
  has_session: false,
  session_id: null,
  current_stage: null,
  updated_at: null,
  recording_access: "allowed",
};

function makePlanState(overrides: Partial<PlanState> = {}): PlanState {
  return {
    plan: "free",
    valid_from: null,
    valid_until: null,
    free_person_id: null,
    selection_epoch: 1,
    free_person_selection_required: true,
    person_count: 2,
    can_add_person: false,
    purchase_id: null,
    purchase_status: "expired",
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
  signOutMock.mockReset();
  fetchPersonMock.mockReset();
  fetchConversationSessionSummaryMock.mockReset();
  discardConversationSessionMock.mockReset();
  fetchPersonsMock.mockReset();
  fetchPlanMock.mockReset();
  selectFreePersonMock.mockReset();
  openPlanMock.mockReset();
  selectPersonMock.mockReset();
});

describe("PersonHome", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonHome />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchPersonMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("未ログインなら、ログイン画面へ移動する", async () => {
    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonHome />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetchPersonMock).not.toHaveBeenCalled();
  });

  it("本人が選択されていなければ、入口(/persons)で復元し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue(null);

    render(<PersonHome />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/persons"));
    expect(fetchPersonMock).not.toHaveBeenCalled();
  });

  it("選択中の本人の情報と途中会話を、Tokenを付けて取得して呼び名を表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    expect(
      await screen.findByRole("heading", { name: "花子" }),
    ).toBeInTheDocument();

    expect(fetchPersonMock).toHaveBeenCalledWith("test-token", "a");
    expect(fetchConversationSessionSummaryMock).toHaveBeenCalledWith(
      "test-token",
      "a",
    );
  });

  it("本人の情報の取得後に、選択中の本人の「最近の大切なことば」を表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    expect(await screen.findByTestId("recent-person-words")).toHaveTextContent(
      "a",
    );
  });

  it("本人の情報を取得できなかったときは、「最近の大切なことば」を表示しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockRejectedValue(new Error("network"));
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    await screen.findByText("本人の情報を取得できませんでした");
    expect(screen.queryByTestId("recent-person-words")).not.toBeInTheDocument();
  });

  it("ログアウトしたら、表示していた本人の情報を残さない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);

    const { rerender } = render(<PersonHome />);
    await screen.findByRole("heading", { name: "花子" });

    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);
    rerender(<PersonHome />);

    expect(
      screen.queryByRole("heading", { name: "花子" }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole("heading", { name: "前回の続き" }),
    ).not.toBeInTheDocument();

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("別の利用者に切り替わったら、前の利用者の本人の情報を残さない", async () => {
    setAuth("signedIn", "user-1");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    const { rerender } = render(<PersonHome />);
    await screen.findByRole("heading", { name: "花子" });

    // 同じ本人IDでも、利用者が違えば別の結果として扱う
    // 取得は終わらない状態にして、前の表示が消えることを確認する
    fetchPersonMock.mockReturnValue(new Promise(() => {}));
    setAuth("signedIn", "user-2");

    rerender(<PersonHome />);

    expect(
      screen.queryByRole("heading", { name: "花子" }),
    ).not.toBeInTheDocument();

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("本人が変わったら、新しい本人の取得が終わるまで、前の本人の情報を残さない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    const { rerender } = render(<PersonHome />);
    await screen.findByRole("heading", { name: "花子" });

    fetchPersonMock.mockReturnValue(new Promise(() => {}));
    mockUseSelectedPerson.mockReturnValue("b");

    rerender(<PersonHome />);

    expect(
      screen.queryByRole("heading", { name: "花子" }),
    ).not.toBeInTheDocument();

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("途中会話があれば「前回の続き」を表示する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);

    render(<PersonHome />);

    expect(
      await screen.findByRole("heading", { name: "前回の続き" }),
    ).toBeInTheDocument();
  });

  it("reflectionの途中会話は振り返り画面から再開する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...sessionSummary,
      current_stage: "reflection",
    });

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/reflection"),
    );
  });

  it("reviewの途中会話はAI整理結果の確認画面(UI-013)から再開する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...sessionSummary,
      current_stage: "review",
    });

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/review"),
    );
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
  });

  it("proposalの途中会話は提案画面から再開し、会話を破棄しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/proposal"),
    );
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
  });

  it("confirmationの途中会話は最終確認画面から再開し、会話を破棄しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...sessionSummary,
      current_stage: "confirmation",
    });

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/confirmation"),
    );
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
  });

  it("途中会話がなければ「前回の続き」を表示しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    await screen.findByRole("heading", { name: "花子" });

    expect(
      screen.queryByRole("heading", { name: "前回の続き" }),
    ).not.toBeInTheDocument();
  });

  it("途中会話がなければ、「新しい会話を始める」でテーマ選択(UI-006)へ移動する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/theme"),
    );
  });

  it("無料対象の選択が必要なら、会話を開始せず選択ダイアログを開く", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState());

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    expect(
      await screen.findByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).toBeInTheDocument();
    expect(fetchPersonsMock).toHaveBeenCalledWith("test-token");
    expect(fetchPlanMock).toHaveBeenCalledWith("test-token");
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
  });

  it("再開時に無料対象の選択が必要なら、会話を再開せず選択ダイアログを開く", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...sessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState());

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    expect(
      await screen.findByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/proposal");
  });

  it("本人が1名だけなら無料対象を確定し、ダイアログを出さずテーマ選択へ進む", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState({ person_count: 1 }));
    selectFreePersonMock.mockResolvedValue(
      makePlanState({
        free_person_id: "a",
        free_person_selection_required: false,
        person_count: 1,
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    await waitFor(() =>
      expect(selectFreePersonMock).toHaveBeenCalledWith("test-token", {
        person_id: "a",
        selection_epoch: 1,
        only_if_sole_person: true,
      }),
    );
    expect(pushMock).toHaveBeenCalledWith("/conversation/theme");
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).not.toBeInTheDocument();
  });

  it("1名の自動確定前に本人が増えた場合は、会話へ進まず選択ダイアログへ切り替える", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock
      .mockResolvedValueOnce([
        { id: "a", display_name: "花子", relationship: "mother" },
      ])
      .mockResolvedValueOnce([
        { id: "a", display_name: "花子", relationship: "mother" },
        { id: "b", display_name: "太郎", relationship: "father" },
      ]);
    fetchPlanMock
      .mockResolvedValueOnce(makePlanState({ person_count: 1 }))
      .mockResolvedValueOnce(makePlanState({ person_count: 2 }));
    selectFreePersonMock.mockRejectedValue(
      new ApiError(
        409,
        "PLAN_STATE_CHANGED",
        "利用状況が変更されています。",
        null,
        null,
      ),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    expect(
      await screen.findByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /花子/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /太郎/ })).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
    expect(fetchPlanMock).toHaveBeenCalledTimes(2);
    expect(fetchPersonsMock).toHaveBeenCalledTimes(2);
  });

  it("本人が1名だけなら無料対象を確定し、ダイアログを出さず途中会話を再開する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...sessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState({ person_count: 1 }));
    selectFreePersonMock.mockResolvedValue(
      makePlanState({
        free_person_id: "a",
        free_person_selection_required: false,
        person_count: 1,
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/proposal"),
    );
    expect(
      screen.queryByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).not.toBeInTheDocument();
  });

  it("本人1名の確定応答が失われても、GETで確定済みならテーマ選択へ進む", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
    ]);
    fetchPlanMock
      .mockResolvedValueOnce(makePlanState({ person_count: 1 }))
      .mockResolvedValueOnce(
        makePlanState({
          free_person_id: "a",
          free_person_selection_required: false,
          person_count: 1,
        }),
      );
    selectFreePersonMock.mockRejectedValue(new Error("network"));

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/theme"),
    );
    expect(fetchPlanMock).toHaveBeenCalledTimes(2);
  });

  it("本人1名の無料対象を確定できなければ、会話へ進まず再確認を案内する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState({ person_count: 1 }));
    selectFreePersonMock.mockRejectedValue(new Error("network"));

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    expect(
      await screen.findByText("利用状況を確認できませんでした"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("通信環境を確認して、もう一度お試しください。"),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
    expect(
      screen.queryByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).not.toBeInTheDocument();
  });

  it("最新のplanStateで閲覧中の本人が無料対象なら、選択ダイアログを開かず会話を開始する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        free_person_id: "a",
        free_person_selection_required: false,
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/theme"),
    );
    expect(
      screen.queryByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).not.toBeInTheDocument();
  });

  it("最新のplanStateで別の本人が無料対象なら、選択ダイアログを開かずプラン確認を案内する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(
      makePlanState({
        free_person_id: "b",
        free_person_selection_required: false,
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    expect(
      await screen.findByText("この方の会話は現在保存できません"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
  });

  it("無料対象の確定後はホームへ戻るだけで、利用者が改めて開始したときに会話へ進む", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState());
    selectFreePersonMock.mockResolvedValue(
      makePlanState({
        free_person_id: "a",
        free_person_selection_required: false,
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(await screen.findByRole("radio", { name: /花子/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));

    await waitFor(() => expect(selectPersonMock).toHaveBeenCalledWith("a"));
    expect(replaceMock).toHaveBeenCalledWith("/home");
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
    expect(
      screen.queryByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).not.toBeInTheDocument();

    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);
    fireEvent.click(screen.getByRole("button", { name: "新しい会話を始める" }));

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/theme"),
    );
  });

  it("別の本人を無料対象に確定した場合も、本人を切り替えてホームへ戻るだけにする", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...noSessionSummary,
      recording_access: "select_free_person",
    });
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState());
    selectFreePersonMock.mockResolvedValue(
      makePlanState({
        free_person_id: "b",
        free_person_selection_required: false,
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(await screen.findByRole("radio", { name: /太郎/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));

    await waitFor(() => expect(selectPersonMock).toHaveBeenCalledWith("b"));
    expect(replaceMock).toHaveBeenCalledWith("/home");
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/proposal");
  });

  it("無料対象外なら会話を再開せず、プラン確認へ進める", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue({
      ...sessionSummary,
      recording_access: "family_plan_required",
    });

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    expect(
      await screen.findByText("この方の会話は現在保存できません"),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/proposal");

    fireEvent.click(screen.getByRole("button", { name: "プランを確認する" }));
    expect(openPlanMock).toHaveBeenCalledWith({
      source: "person-home",
      personId: "a",
    });
  });

  it("再開時の利用状況確認に失敗したら、再試行でも再開処理を行う", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock
      .mockResolvedValueOnce(sessionSummary)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(sessionSummary);

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "続きから再開する" }),
    );

    expect(
      await screen.findByText("利用状況を確認できませんでした"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/proposal"),
    );
    expect(
      screen.queryByRole("button", { name: "破棄して新しく始める" }),
    ).not.toBeInTheDocument();
  });

  it("利用状況の確認失敗では、古い利用制限状態を確定表示しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock
      .mockResolvedValueOnce({
        ...noSessionSummary,
        recording_access: "family_plan_required",
      })
      .mockRejectedValueOnce(new Error("network"));

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    expect(
      await screen.findByText("利用状況を確認できませんでした"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("この方の会話は現在保存できません"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "プランを確認する" }),
    ).not.toBeInTheDocument();
  });

  it("途中会話があるときは、破棄の確認を取り消しても会話を保持する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);

    render(<PersonHome />);

    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "記録を見る方を切り替える" }),
    ).toBeDisabled();
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("確認後に現在の途中会話だけを破棄し、新しい会話へ進む", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    discardConversationSessionMock.mockResolvedValue(undefined);

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    expect(discardConversationSessionMock).not.toHaveBeenCalled();

    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/theme"),
    );
    expect(discardConversationSessionMock).toHaveBeenCalledExactlyOnceWith(
      "test-token",
      "s1",
    );
  });

  it("破棄直前に利用期限が切れたら、途中会話を保持してプラン確認を案内する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    discardConversationSessionMock.mockRejectedValue(
      new ApiError(403, "FAMILY_PLAN_REQUIRED", "要プラン", null, null),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );

    expect(
      await screen.findByText("この方の会話は現在保存できません"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "前回の続き" }),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
  });

  it("破棄直前に無料対象の選択が必要になったら、途中会話を保持して選択ダイアログを開く", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    discardConversationSessionMock.mockRejectedValue(
      new ApiError(
        409,
        "FREE_PERSON_SELECTION_REQUIRED",
        "選択が必要",
        null,
        null,
      ),
    );
    fetchPersonsMock.mockResolvedValue([
      { id: "a", display_name: "花子", relationship: "mother" },
      { id: "b", display_name: "太郎", relationship: "father" },
    ]);
    fetchPlanMock.mockResolvedValue(makePlanState());

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );

    expect(
      await screen.findByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "前回の続き" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("利用状況を確認できませんでした"),
    ).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conversation/theme");
  });

  it("削除結果が分からないときは進まず、会話の状態を再取得する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    discardConversationSessionMock.mockRejectedValue(new Error("network"));

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );

    expect(
      await screen.findByText("途中の会話の状態を確認できませんでした"),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "新しい会話を始める" }),
    ).toBeDisabled();

    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);
    fireEvent.click(screen.getByRole("button", { name: "状態を確認する" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "新しい会話を始める" }),
      ).toBeEnabled(),
    );
    expect(fetchConversationSessionSummaryMock).toHaveBeenCalledTimes(3);
    expect(
      screen.queryByText("途中の会話の状態を確認できませんでした"),
    ).not.toBeInTheDocument();
  });

  it("削除に失敗して会話が残っていれば、状態確認後も新規開始へ進まない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    discardConversationSessionMock.mockRejectedValue(new Error("network"));

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "状態を確認する" }),
    );

    expect(
      await screen.findByRole("heading", { name: "前回の続き" }),
    ).toBeInTheDocument();
    expect(fetchConversationSessionSummaryMock).toHaveBeenCalledTimes(3);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("削除中は確認操作を連打できない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    let finishDelete: (() => void) | undefined;
    discardConversationSessionMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finishDelete = resolve;
      }),
    );

    render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );

    expect(
      await screen.findByRole("button", { name: "破棄しています…" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "キャンセル" })).toBeDisabled();
    expect(discardConversationSessionMock).toHaveBeenCalledTimes(1);
    finishDelete?.();
    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/conversation/theme"),
    );
  });

  it("確認中に本人が変わったら、前の本人の会話を削除しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);

    const { rerender } = render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    mockUseSelectedPerson.mockReturnValue("b");
    fetchPersonMock.mockResolvedValue({ ...person, id: "b" });
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);
    rerender(<PersonHome />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(discardConversationSessionMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("削除中に本人が変わっても、その本人の新しい会話へは遷移しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    let finishDelete: (() => void) | undefined;
    discardConversationSessionMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finishDelete = resolve;
      }),
    );

    const { rerender } = render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );
    await waitFor(() =>
      expect(discardConversationSessionMock).toHaveBeenCalledTimes(1),
    );

    mockUseSelectedPerson.mockReturnValue("b");
    fetchPersonMock.mockResolvedValue({ ...person, id: "b" });
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);
    rerender(<PersonHome />);
    finishDelete?.();

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("削除中にホームを離れた場合は、応答後にテーマ画面へ戻さない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);
    let finishDelete: (() => void) | undefined;
    discardConversationSessionMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finishDelete = resolve;
      }),
    );

    const { unmount } = render(<PersonHome />);
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい会話を始める" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "破棄して新しく始める" }),
    );
    await waitFor(() =>
      expect(discardConversationSessionMock).toHaveBeenCalledTimes(1),
    );

    unmount();
    await act(async () => {
      finishDelete?.();
    });

    expect(pushMock).not.toHaveBeenCalled();
  });

  it("取得に失敗したらエラーを表示し、もう一度試すと取得し直す", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockRejectedValueOnce(new Error("network"));
    fetchPersonMock.mockResolvedValueOnce(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    expect(
      await screen.findByText("本人の情報を取得できませんでした"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(
      await screen.findByRole("heading", { name: "花子" }),
    ).toBeInTheDocument();
  });

  it("取得に失敗したとき、「本人を選び直す」で本人選択(UI-018)へ直接進む", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockRejectedValue(new Error("not found"));
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(
      await screen.findByRole("button", { name: "本人を選び直す" }),
    );

    expect(pushMock).toHaveBeenCalledWith("/persons/select");
  });

  it("「記録を見る方を切り替える」で、本人選択(UI-018)へ進む", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(
      await screen.findByRole("button", {
        name: "記録を見る方を切り替える",
      }),
    );

    expect(pushMock).toHaveBeenCalledWith("/persons/select");
  });

  it("途中会話があるときも、「記録を見る方を切り替える」は押せる", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(sessionSummary);

    render(<PersonHome />);

    expect(
      await screen.findByRole("button", {
        name: "記録を見る方を切り替える",
      }),
    ).toBeEnabled();
  });

  it("本人ホームのメニューボタンから、メニュー・設定を開閉できる", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));

    expect(
      screen.getByRole("dialog", { name: "メニュー・設定" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "メニューを閉じる" }));

    expect(
      screen.queryByRole("dialog", { name: "メニュー・設定" }),
    ).not.toBeInTheDocument();
  });

  it("メニューから「人生会議（ACP）と、このアプリについて」へ進める", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));

    const menu = screen.getByRole("dialog", {
      name: "メニュー・設定",
    });

    fireEvent.click(
      within(menu).getByRole("button", {
        name: "人生会議（ACP）と、このアプリについて",
      }),
    );

    expect(pushMock).toHaveBeenCalledWith("/about");
    expect(menu).toBeVisible();
  });

  it("メニューから本人プロフィール編集へ進める", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));

    const menu = screen.getByRole("dialog", {
      name: "メニュー・設定",
    });

    fireEvent.click(
      within(menu).getByRole("button", {
        name: "お話しする方のプロフィールを編集",
      }),
    );

    expect(pushMock).toHaveBeenCalledWith("/persons/edit");
    expect(menu).toBeVisible();
  });

  it("メニューから本人切り替えへ進める", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);

    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));

    const menu = screen.getByRole("dialog", {
      name: "メニュー・設定",
    });

    fireEvent.click(
      within(menu).getByRole("button", {
        name: "記録を見る方を切り替える",
      }),
    );

    expect(pushMock).toHaveBeenCalledWith("/persons/select");
    expect(menu).toBeVisible();
  });

  it("メニューから現在の本人を戻り先としてプランを確認できる", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);

    render(<PersonHome />);
    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));

    const menu = screen.getByRole("dialog", { name: "メニュー・設定" });

    fireEvent.click(
      within(menu).getByRole("button", { name: "プランを確認する" }),
    );

    expect(openPlanMock).toHaveBeenCalledWith({
      source: "menu",
      personId: "a",
    });
    expect(menu).toBeVisible();
  });

  it("メニューからログアウトすると、トップへ移動する", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);
    signOutMock.mockResolvedValue(undefined);

    render(<PersonHome />);

    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));

    const menu = screen.getByRole("dialog", {
      name: "メニュー・設定",
    });

    fireEvent.click(within(menu).getByRole("button", { name: "ログアウト" }));

    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).toHaveBeenCalledWith("/");
    });
  });

  it("メニューからログアウトして認証状態が未ログインになっても、ログイン画面へは移動しない", async () => {
    setAuth("signedIn");
    mockUseSelectedPerson.mockReturnValue("a");
    fetchPersonMock.mockResolvedValue(person);
    fetchConversationSessionSummaryMock.mockResolvedValue(noSessionSummary);
    signOutMock.mockResolvedValue(undefined);

    const { rerender } = render(<PersonHome />);

    fireEvent.click(await screen.findByRole("button", { name: "メニュー" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "メニュー・設定" })).getByRole(
        "button",
        { name: "ログアウト" },
      ),
    );

    setAuth("signedOut");
    mockUseSelectedPerson.mockReturnValue(null);
    rerender(<PersonHome />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"));
    expect(replaceMock).not.toHaveBeenCalledWith("/login");
  });
});
