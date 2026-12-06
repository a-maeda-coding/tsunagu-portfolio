import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { PlanState } from "@/types/api/payments";
import type { PersonSummary } from "@/types/api/persons";

import { fetchPlan, selectFreePerson } from "../api";
import { FreePersonSelectionDialog } from "./FreePersonSelectionDialog";

const { mockUseAuth, replaceMock, selectPersonMock } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  replaceMock: vi.fn(),
  selectPersonMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  usePersonSelection: () => ({ selectPerson: selectPersonMock }),
}));

vi.mock("../api", () => ({
  fetchPlan: vi.fn(),
  selectFreePerson: vi.fn(),
}));

const fetchPlanMock = vi.mocked(fetchPlan);
const selectFreePersonMock = vi.mocked(selectFreePerson);
const getIdToken = vi.fn().mockResolvedValue("test-token");

const persons: PersonSummary[] = [
  { id: "person-a", display_name: "花子", relationship: "mother" },
  { id: "person-b", display_name: "太郎", relationship: "father" },
];

const selectionRequired: PlanState = {
  plan: "free",
  valid_from: "2025-10-08T09:00:00Z",
  valid_until: "2026-10-08T09:00:00Z",
  free_person_id: null,
  selection_epoch: 2,
  free_person_selection_required: true,
  person_count: 2,
  can_add_person: false,
  purchase_id: "purchase-old",
  purchase_status: "fulfilled",
  purchase_action: "create",
};

beforeEach(() => {
  replaceMock.mockReset();
  selectPersonMock.mockReset();
  fetchPlanMock.mockReset();
  selectFreePersonMock.mockReset();
  mockUseAuth.mockReturnValue({ getIdToken });
});

function renderDialog(onClose = vi.fn(), onPlanStateChange = vi.fn()) {
  return {
    onClose,
    onPlanStateChange,
    ...render(
      <FreePersonSelectionDialog
        open
        persons={persons}
        planState={selectionRequired}
        onClose={onClose}
        onPlanStateChange={onPlanStateChange}
      />,
    ),
  };
}

describe("FreePersonSelectionDialog", () => {
  it("無料と有料の人数差を説明し、複数名では選ばなかった方の記録閲覧を案内する", () => {
    renderDialog();

    expect(
      screen.getByRole("heading", {
        name: "無料で会話を記録する方を1名選んでください",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/無料利用では、会話を記録できる方は1名です。/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /つなぐプラス（有料プラン）では、最大3名まで登録して会話を記録できます。/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /ここで選んだ方は、次につなぐプラスを利用するまで変更できません。/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /選ばなかった方の保存済み記録も、引き続き閲覧できます。/,
      ),
    ).toBeInTheDocument();
  });

  it("候補を選ぶだけでは確定せず、決定操作で本人IDとepochを送る", async () => {
    selectFreePersonMock.mockResolvedValue({
      ...selectionRequired,
      free_person_id: "person-a",
      free_person_selection_required: false,
    });
    const { onClose } = renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /花子/ }));
    expect(selectFreePersonMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));

    await waitFor(() =>
      expect(selectFreePersonMock).toHaveBeenCalledWith("test-token", {
        person_id: "person-a",
        selection_epoch: 2,
      }),
    );
    expect(selectPersonMock).toHaveBeenCalledWith("person-a");
    expect(onClose).toHaveBeenCalled();
    expect(replaceMock).toHaveBeenCalledWith("/home");
  });

  it("今は選ばないでは確定せず、元画面を閉じるだけにする", () => {
    const { onClose } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "今は選ばない" }));

    expect(onClose).toHaveBeenCalled();
    expect(selectFreePersonMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("候補が1名だけ渡された場合は、選ばなかった方の記録案内を表示しない", () => {
    render(
      <FreePersonSelectionDialog
        open
        persons={[persons[0]]}
        planState={{ ...selectionRequired, person_count: 1 }}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/無料利用では、会話を記録できる方は1名です。/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        /選ばなかった方の保存済み記録も、引き続き閲覧できます。/,
      ),
    ).not.toBeInTheDocument();
  });

  it("確定結果が確認できない間は成功扱いにせず、再確認だけを案内する", async () => {
    selectFreePersonMock.mockRejectedValue(new Error("network"));
    fetchPlanMock.mockRejectedValue(new Error("network"));
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /花子/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));

    expect(
      await screen.findByText(
        "選択結果を確認できませんでした。もう一度確認してください。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "再確認する" }),
    ).toBeInTheDocument();
    expect(selectPersonMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("競合時に別の本人が確定済みなら案内を残し、閲覧中の本人を切り替えない", async () => {
    selectFreePersonMock.mockRejectedValue(
      new ApiError(409, "FREE_PERSON_ALREADY_SELECTED", "競合", null, null),
    );
    fetchPlanMock.mockResolvedValue({
      ...selectionRequired,
      free_person_id: "person-b",
      free_person_selection_required: false,
    });
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /花子/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));

    expect(
      await screen.findByText(
        "利用状況が更新されました。最新の状態をご確認ください。",
      ),
    ).toBeInTheDocument();
    expect(selectFreePersonMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("radio", { name: /太郎/ })).toBeChecked();
    expect(
      screen.getByRole("button", { name: "この方に決定する" }),
    ).toBeDisabled();
    expect(selectPersonMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("結果不明の再確認で選んだ本人の確定を確認できた場合だけホームへ進む", async () => {
    selectFreePersonMock.mockRejectedValue(new Error("network"));
    fetchPlanMock
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ...selectionRequired,
        free_person_id: "person-a",
        free_person_selection_required: false,
      });
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /花子/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));
    fireEvent.click(await screen.findByRole("button", { name: "再確認する" }));

    await waitFor(() =>
      expect(selectPersonMock).toHaveBeenCalledWith("person-a"),
    );
    expect(replaceMock).toHaveBeenCalledWith("/home");
  });

  it("結果不明後の再確認で未確定のままと確認できたら、再び明示的に決定できる", async () => {
    selectFreePersonMock.mockRejectedValue(new Error("network"));
    fetchPlanMock
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(selectionRequired);
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /花子/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));
    fireEvent.click(await screen.findByRole("button", { name: "再確認する" }));

    await waitFor(() =>
      expect(
        screen.queryByText(
          "選択結果を確認できませんでした。もう一度確認してください。",
        ),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", { name: "この方に決定する" }),
    ).toBeEnabled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("epochが更新されて選択が必要なままなら、候補を外して更新案内を残す", async () => {
    selectFreePersonMock.mockRejectedValue(
      new ApiError(409, "PLAN_STATE_CHANGED", "競合", null, null),
    );
    fetchPlanMock.mockResolvedValue({
      ...selectionRequired,
      selection_epoch: 3,
    });
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /花子/ }));
    fireEvent.click(screen.getByRole("button", { name: "この方に決定する" }));

    expect(
      await screen.findByText(
        "利用状況が更新されました。最新の状態をご確認ください。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /花子/ })).not.toBeChecked();
  });
});
