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
  fetchConversationSession,
  updateConversationSessionStage,
} from "@/features/conversation-session/api";
import { ApiError } from "@/lib/api-client";
import type {
  ConversationSession,
  DraftCandidate,
} from "@/types/api/conversation-sessions";

import { saveConversationDraft } from "../api";
import { ReviewScreen } from "./ReviewScreen";

const { mockUseAuth, mockUseSelectedPerson, push, replace } = vi.hoisted(
  () => ({
    mockUseAuth: vi.fn(),
    mockUseSelectedPerson: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));
vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));
vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mockUseSelectedPerson(),
}));
vi.mock("@/features/conversation-session/api", () => ({
  fetchConversationSession: vi.fn(),
  updateConversationSessionStage: vi.fn(),
}));
vi.mock("../api", () => ({ saveConversationDraft: vi.fn() }));

const fetchMock = vi.mocked(fetchConversationSession);
const saveMock = vi.mocked(saveConversationDraft);
const stageMock = vi.mocked(updateConversationSessionStage);
const getIdToken = vi.fn().mockResolvedValue("test-token");

const CANDIDATES: DraftCandidate[] = [
  {
    draft_id: "550e8400-e29b-41d4-a716-446655440001",
    text: "できれば家で暮らしたいかな",
    category: "person_words",
    include_in_record: true,
  },
  {
    draft_id: "550e8400-e29b-41d4-a716-446655440002",
    text: "架空のどちらとも言えない内容",
    category: "uncertain",
    include_in_record: false,
  },
];

// 空欄の候補がある間の案内(画面設計6.13)
const CANCELABLE_BLANK_NOTE =
  "空欄の候補があります。内容を入力するか、「追加を取り消す」を選んでください。";
const UNCANCELABLE_BLANK_NOTE =
  "空欄の候補は保存できません。内容を入力してください。記録に含めない場合も、内容を入力したうえで「記録に残す」を外してください。";

function reviewSession(
  overrides: Partial<ConversationSession> = {},
): ConversationSession {
  return {
    id: "s1",
    person_id: "a",
    selected_item_id: 10,
    opening_phrase: "架空の話しかけ方",
    follow_up_phrases: [],
    conversation_note: "母は「できれば家で暮らしたいかな」と話していた。",
    draft_candidates: CANDIDATES,
    current_stage: "review",
    created_at: "2026-10-01T10:00:00+09:00",
    updated_at: "2026-10-01T10:00:00+09:00",
    ...overrides,
  };
}

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  saveMock.mockReset();
  stageMock.mockReset();
  saveMock.mockImplementation(async (_t, _s, value) => ({
    draft_candidates: value,
    current_stage: "review",
  }));
  mockUseAuth.mockReturnValue({
    status: "signedIn",
    user: { uid: "u1" },
    getIdToken,
  });
  mockUseSelectedPerson.mockReturnValue("a");
});

async function renderReady(session = reviewSession()) {
  fetchMock.mockResolvedValue(session);
  render(<ReviewScreen />);
  await screen.findByRole("heading", { name: "AIの整理結果を確認する" });
}

describe("ReviewScreen", () => {
  it("保存済みの候補を、本文・分類・記録に残すかとともに表示する", async () => {
    await renderReady();

    expect(fetchMock).toHaveBeenCalledWith("test-token", "a");
    expect(screen.getByLabelText("候補1")).toHaveValue(
      "できれば家で暮らしたいかな",
    );
    const first = screen.getByLabelText("候補1").closest("li")!;
    expect(
      within(first).getByRole("radio", { name: "大切なことば" }),
    ).toBeChecked();
    expect(within(first).getByLabelText("記録に残す")).toBeChecked();
    const second = screen.getByLabelText("候補2").closest("li")!;
    expect(
      within(second).getByRole("radio", { name: "判断できない・曖昧" }),
    ).toBeChecked();
    expect(within(second).getByLabelText("記録に残す")).not.toBeChecked();
  });

  it("分類は利用者向けの表示名の、縦に並ぶラジオ選択で選べる(ブラウザ標準のメニューは使わない)", async () => {
    await renderReady();

    const card = screen.getByLabelText("候補1").closest("li")!;
    const group = within(card).getByRole("group", { name: "分類" });
    expect(within(card).queryByRole("combobox")).toBeNull();
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => radio.closest("label")!.textContent)).toEqual([
      "大切なことば",
      "あなたの気づき",
      "判断できない・曖昧",
    ]);
  });

  it("候補ごとに、別の分類グループになる(1つの候補の分類を変えても、ほかの候補は変わらない)", async () => {
    await renderReady();

    const first = screen.getByLabelText("候補1").closest("li")!;
    const second = screen.getByLabelText("候補2").closest("li")!;
    fireEvent.click(
      within(first).getByRole("radio", { name: "あなたの気づき" }),
    );

    expect(
      within(first).getByRole("radio", { name: "あなたの気づき" }),
    ).toBeChecked();
    expect(
      within(second).getByRole("radio", { name: "判断できない・曖昧" }),
    ).toBeChecked();
  });

  it("「元の振り返りを見る」で原文を参照できる(編集はできない)", async () => {
    await renderReady();

    const details = screen.getByText("元の振り返りを見る").closest("details")!;
    expect(
      within(details).getByText(
        "母は「できれば家で暮らしたいかな」と話していた。",
      ),
    ).toBeInTheDocument();
    expect(within(details).queryByRole("textbox")).toBeNull();
  });

  it("候補を修正すると、1000ms後に修正後の候補一覧を途中保存する", async () => {
    await renderReady();
    vi.useFakeTimers();
    try {
      fireEvent.change(screen.getByLabelText("候補1"), {
        target: { value: "できれば家で暮らしたい" },
      });
      fireEvent.click(
        within(screen.getByLabelText("候補2").closest("li")!).getByRole(
          "radio",
          { name: "あなたの気づき" },
        ),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    } finally {
      vi.useRealTimers();
    }

    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith("test-token", "s1", [
      { ...CANDIDATES[0], text: "できれば家で暮らしたい" },
      { ...CANDIDATES[1], category: "family_insight" },
    ]);
    expect(await screen.findByText("途中まで保存しました")).toBeInTheDocument();
  });

  it("「AI整理にない内容を追加」で、判断できない・記録に残さない空の候補を追加する", async () => {
    await renderReady();

    fireEvent.click(
      screen.getByRole("button", { name: "AI整理にない内容を追加" }),
    );

    const added = screen.getByLabelText("候補3");
    expect(added).toHaveValue("");
    const card = added.closest("li")!;
    expect(
      within(card).getByRole("radio", { name: "判断できない・曖昧" }),
    ).toBeChecked();
    expect(within(card).getByLabelText("記録に残す")).not.toBeChecked();
    expect(within(card).getByRole("alert")).toHaveTextContent(
      "内容を入力してください。",
    );
  });

  it("空欄の候補がある間は途中保存しない", async () => {
    await renderReady();
    vi.useFakeTimers();
    try {
      fireEvent.click(
        screen.getByRole("button", { name: "AI整理にない内容を追加" }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
    } finally {
      vi.useRealTimers();
    }

    expect(saveMock).not.toHaveBeenCalled();
    expect(screen.getByText("未保存の変更があります")).toBeInTheDocument();
  });

  it.each([
    ["0件", []],
    ["1件", [CANDIDATES[0]]],
    ["複数件", CANDIDATES],
  ])(
    "AI生成候補が%sのとき、追加した空欄の候補を取り消すと元の候補に戻り、最終確認へ進める",
    async (_, initial) => {
      stageMock.mockResolvedValue({
        id: "s1",
        current_stage: "confirmation",
        updated_at: "",
      });
      await renderReady(reviewSession({ draft_candidates: initial }));

      fireEvent.click(
        screen.getByRole("button", { name: "AI整理にない内容を追加" }),
      );
      const added = screen.getByLabelText(`候補${initial.length + 1}`);
      fireEvent.click(
        within(added.closest("li")!).getByRole("button", {
          name: "追加を取り消す",
        }),
      );

      expect(
        screen.queryByLabelText(`候補${initial.length + 1}`),
      ).not.toBeInTheDocument();
      initial.forEach((candidate, index) => {
        expect(screen.getByLabelText(`候補${index + 1}`)).toHaveValue(
          candidate.text,
        );
      });
      expect(screen.queryByText("未保存の変更があります")).toBeNull();
      expect(
        screen.getByRole("button", { name: "AI整理にない内容を追加" }),
      ).toBeEnabled();

      fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

      await waitFor(() =>
        expect(push).toHaveBeenCalledWith("/conversation/confirmation"),
      );
      // 取得済みの候補から変わっていないため、draftは保存しない
      expect(saveMock).not.toHaveBeenCalled();
      expect(stageMock).toHaveBeenCalledWith(
        "test-token",
        "s1",
        "confirmation",
      );
    },
  );

  it("空欄の候補がある間は、新しい候補を追加できない", async () => {
    await renderReady();
    const addButton = screen.getByRole("button", {
      name: "AI整理にない内容を追加",
    });

    fireEvent.click(addButton);
    expect(addButton).toBeDisabled();
    expect(screen.getByText(CANCELABLE_BLANK_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(UNCANCELABLE_BLANK_NOTE)).toBeNull();
    expect(addButton).toHaveAccessibleDescription(CANCELABLE_BLANK_NOTE);
    fireEvent.click(addButton);
    expect(screen.queryByLabelText("候補4")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("候補3"), {
      target: { value: "子どもには迷惑をかけたくない" },
    });
    expect(addButton).toBeEnabled();
    expect(screen.queryByText(CANCELABLE_BLANK_NOTE)).toBeNull();
    expect(addButton).not.toHaveAccessibleDescription();
  });

  it("新規・未送信の空欄候補と、取り消せない空欄候補が両方あれば、両方の案内を表示する", async () => {
    await renderReady();
    const addButton = screen.getByRole("button", {
      name: "AI整理にない内容を追加",
    });

    fireEvent.click(addButton);
    fireEvent.change(screen.getByLabelText("候補1"), {
      target: { value: "" },
    });

    expect(screen.getByText(CANCELABLE_BLANK_NOTE)).toBeInTheDocument();
    expect(screen.getByText(UNCANCELABLE_BLANK_NOTE)).toBeInTheDocument();
    expect(addButton).toBeDisabled();
    expect(addButton).toHaveAccessibleDescription(
      `${CANCELABLE_BLANK_NOTE} ${UNCANCELABLE_BLANK_NOTE}`,
    );

    // 追加を取り消すと、取り消せない空欄候補の案内だけが残る
    fireEvent.click(
      within(screen.getByLabelText("候補3").closest("li")!).getByRole(
        "button",
        { name: "追加を取り消す" },
      ),
    );
    expect(screen.queryByText(CANCELABLE_BLANK_NOTE)).toBeNull();
    expect(screen.getByText(UNCANCELABLE_BLANK_NOTE)).toBeInTheDocument();
    expect(addButton).toBeDisabled();
  });

  it("AI生成候補・保存済みの候補は、空欄にしても取り消せない", async () => {
    await renderReady();

    fireEvent.change(screen.getByLabelText("候補1"), {
      target: { value: "" },
    });

    expect(
      screen.queryByRole("button", { name: "追加を取り消す" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "AI整理にない内容を追加" }),
    ).toBeDisabled();
    expect(screen.getByText(UNCANCELABLE_BLANK_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(CANCELABLE_BLANK_NOTE)).toBeNull();
    // 記録に含めない場合は、従来どおり「記録に残す」を外せる
    const first = screen.getByLabelText("候補1").closest("li")!;
    fireEvent.click(within(first).getByLabelText("記録に残す"));
    expect(within(first).getByLabelText("記録に残す")).not.toBeChecked();
  });

  it("入力して保存へ送った追加候補は、空欄に戻しても取り消せない", async () => {
    await renderReady();
    vi.useFakeTimers();
    try {
      fireEvent.click(
        screen.getByRole("button", { name: "AI整理にない内容を追加" }),
      );
      const added = screen.getByLabelText("候補3");
      expect(
        within(added.closest("li")!).getByRole("button", {
          name: "追加を取り消す",
        }),
      ).toBeInTheDocument();
      fireEvent.change(added, { target: { value: "架空の追加内容" } });
      expect(
        screen.queryByRole("button", { name: "追加を取り消す" }),
      ).not.toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(saveMock).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("候補3"), {
      target: { value: "" },
    });

    expect(
      screen.queryByRole("button", { name: "追加を取り消す" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(UNCANCELABLE_BLANK_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(CANCELABLE_BLANK_NOTE)).toBeNull();
  });

  it("判断できないまま記録に残す候補には、選び直しを案内する", async () => {
    await renderReady();
    const second = screen.getByLabelText("候補2").closest("li")!;

    fireEvent.click(within(second).getByLabelText("記録に残す"));

    expect(
      within(second).getByText(/のままでは記録に残せません/),
    ).toBeInTheDocument();
  });

  it("候補0件でも画面を表示し、追加せずに進めることを案内する", async () => {
    await renderReady(reviewSession({ draft_candidates: [] }));

    expect(
      screen.getByText(/AIが整理できる内容は見つかりませんでした/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "AI整理にない内容を追加" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["途中会話がない", null],
    ["review段階ではない", reviewSession({ current_stage: "reflection" })],
    ["AI整理前(候補がnull)", reviewSession({ draft_candidates: null })],
    [
      "候補の形式が不正",
      // APIが型どおりでない候補を返した場合を再現するため、型を外して渡す
      reviewSession({
        draft_candidates: [
          { text: "draft_idなし" },
        ] as unknown as DraftCandidate[],
      }),
    ],
  ])("%sときはエラーを表示し、もう一度試すで再取得する", async (_, session) => {
    fetchMock
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce(reviewSession());
    render(<ReviewScreen />);

    expect(
      await screen.findByText("AIの整理結果を開けませんでした"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(
      await screen.findByRole("heading", { name: "AIの整理結果を確認する" }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

      render(<ReviewScreen />);

      expect(
        await screen.findByText("現在、この方の会話を開けません"),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "もう一度試す" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "ホームへ戻る" }),
      ).toBeEnabled();
    },
  );

  it("未ログインならログイン画面へ、本人未選択ならホームへ移動する", async () => {
    mockUseAuth.mockReturnValue({
      status: "signedOut",
      user: null,
      getIdToken,
    });
    const { unmount } = render(<ReviewScreen />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    unmount();

    replace.mockReset();
    mockUseAuth.mockReturnValue({
      status: "signedIn",
      user: { uid: "u1" },
      getIdToken,
    });
    mockUseSelectedPerson.mockReturnValue(null);
    render(<ReviewScreen />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ReviewScreen「内容を確認する」", () => {
  it("最新の候補を保存してからstageをconfirmationへ更新し、最終確認へ進む", async () => {
    const calls: string[] = [];
    saveMock.mockImplementation(async (_t, _s, value) => {
      calls.push("draft");
      return { draft_candidates: value, current_stage: "review" };
    });
    stageMock.mockImplementation(async () => {
      calls.push("stage");
      return { id: "s1", current_stage: "confirmation", updated_at: "" };
    });
    await renderReady();

    // 1000msを待たずに、未保存の変更を即時保存する
    fireEvent.change(screen.getByLabelText("候補1"), {
      target: { value: "修正した候補" },
    });
    fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/conversation/confirmation"),
    );
    expect(calls).toEqual(["draft", "stage"]);
    expect(saveMock).toHaveBeenCalledWith("test-token", "s1", [
      { ...CANDIDATES[0], text: "修正した候補" },
      CANDIDATES[1],
    ]);
    expect(stageMock).toHaveBeenCalledWith("test-token", "s1", "confirmation");
  });

  it("候補0件でも、そのまま最終確認へ進める", async () => {
    stageMock.mockResolvedValue({
      id: "s1",
      current_stage: "confirmation",
      updated_at: "",
    });
    await renderReady(reviewSession({ draft_candidates: [] }));

    fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/conversation/confirmation"),
    );
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("空欄の候補があれば、保存もstage更新もせずに修正を求める", async () => {
    await renderReady();

    fireEvent.click(
      screen.getByRole("button", { name: "AI整理にない内容を追加" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

    expect(
      await screen.findByText("入力内容を確認してください"),
    ).toBeInTheDocument();
    expect(saveMock).not.toHaveBeenCalled();
    expect(stageMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("判断できないまま記録に残す候補があれば、先へ進まない", async () => {
    await renderReady();
    const second = screen.getByLabelText("候補2").closest("li")!;
    fireEvent.click(within(second).getByLabelText("記録に残す"));

    fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

    expect(
      await screen.findByText("分類を選び直してください"),
    ).toBeInTheDocument();
    expect(stageMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("候補の保存に失敗したら、stageを更新せず編集中の内容を残す", async () => {
    saveMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信に失敗しました。", null, null),
    );
    await renderReady();
    fireEvent.change(screen.getByLabelText("候補1"), {
      target: { value: "保存できない修正" },
    });

    fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

    expect(await screen.findByText("保存できませんでした")).toBeInTheDocument();
    expect(stageMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("候補1")).toHaveValue("保存できない修正");
    expect(
      screen.getByRole("button", { name: "内容を確認する" }),
    ).toBeEnabled();
  });

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "候補保存が%s %sで拒否されたら、入力を保持して再送を止める",
    async (status, code) => {
      saveMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );
      await renderReady();
      fireEvent.change(screen.getByLabelText("候補1"), {
        target: { value: "保持する修正" },
      });

      fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("保存できていない変更があります"),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "編集中の内容はこの画面を開いている間だけ残り、画面を離れると失われます。必要な場合は、離れる前に内容を控えてください。ホームに戻り、ご利用状況をご確認ください。",
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("候補1")).toHaveValue("保持する修正");
      expect(stageMock).not.toHaveBeenCalled();
      expect(
        screen.getByRole("button", { name: "内容を確認する" }),
      ).toBeDisabled();

      fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(
        screen.getByText(
          "この画面で編集した内容は保存されていません。ホームへ戻ると失われます。",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "このままホームへ戻りますか？" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "編集を続ける" }),
      ).toBeEnabled();
      expect(push).not.toHaveBeenCalled();
      expect(saveMock).toHaveBeenCalledTimes(1);
    },
  );

  it("stage更新に失敗したら、UI-013に留まって再試行できる", async () => {
    stageMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信に失敗しました。", null, null),
    );
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

    expect(
      await screen.findByText("最終確認へ進めませんでした"),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "内容を確認する" }),
    ).toBeEnabled();
  });

  it.each([
    [409, "FREE_PERSON_SELECTION_REQUIRED"],
    [403, "FAMILY_PLAN_REQUIRED"],
  ])(
    "stage更新が%s %sで拒否されたら、再送せずホームへ戻れる",
    async (status, code) => {
      stageMock.mockRejectedValue(
        new ApiError(status, code, "利用制限", null, null),
      );
      await renderReady();

      fireEvent.click(screen.getByRole("button", { name: "内容を確認する" }));

      expect(
        await screen.findByText("現在、この方の会話を保存できません"),
      ).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      expect(
        screen.getByRole("button", { name: "内容を確認する" }),
      ).toBeDisabled();

      fireEvent.click(screen.getByRole("button", { name: "ホームへ戻る" }));
      expect(push).toHaveBeenCalledExactlyOnceWith("/home");
      expect(stageMock).toHaveBeenCalledTimes(1);
    },
  );
});

describe("ReviewScreen「あとで再開する」", () => {
  it("未保存の変更を即時保存してからホームへ戻る(stageは更新しない)", async () => {
    await renderReady();
    fireEvent.change(screen.getByLabelText("候補1"), {
      target: { value: "あとで再開する前の修正" },
    });

    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/home"));
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(stageMock).not.toHaveBeenCalled();
  });

  it("保存できない変更があれば確認し、「編集を続ける」で画面に留まる", async () => {
    await renderReady();
    fireEvent.click(
      screen.getByRole("button", { name: "AI整理にない内容を追加" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    expect(
      await screen.findByText(
        "未保存の変更は失われます。保存済みの内容で、あとで再開しますか？",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "編集を続ける" }));
    expect(push).not.toHaveBeenCalled();
    expect(saveMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText("候補3")).toBeInTheDocument();
  });

  it("保存できない変更があっても、明示的に選んだ場合は保存済みの内容でホームへ戻る", async () => {
    await renderReady();
    fireEvent.click(
      screen.getByRole("button", { name: "AI整理にない内容を追加" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    fireEvent.click(
      await screen.findByRole("button", {
        name: "保存済みの内容でホームへ戻る",
      }),
    );

    expect(push).toHaveBeenCalledWith("/home");
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("保存に失敗したら確認し、選んだ場合だけ保存済みの内容でホームへ戻る", async () => {
    saveMock.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "通信に失敗しました。", null, null),
    );
    await renderReady();
    fireEvent.change(screen.getByLabelText("候補1"), {
      target: { value: "保存できない修正" },
    });
    fireEvent.click(screen.getByRole("button", { name: "あとで再開する" }));

    fireEvent.click(
      await screen.findByRole("button", {
        name: "保存されているところまででホームへ戻る",
      }),
    );

    expect(push).toHaveBeenCalledWith("/home");
  });
});
