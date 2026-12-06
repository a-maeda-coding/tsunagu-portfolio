import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { DraftCandidate } from "@/types/api/conversation-sessions";

import { saveConversationDraft } from "../api";
import type { DraftUpdateResponse } from "../types";
import { DraftValidationError, useDraftAutosave } from "./useDraftAutosave";

vi.mock("../api", () => ({ saveConversationDraft: vi.fn() }));

const saveMock = vi.mocked(saveConversationDraft);
const getIdToken = vi.fn().mockResolvedValue("test-token");

const CANDIDATE: DraftCandidate = {
  draft_id: "550e8400-e29b-41d4-a716-446655440001",
  text: "架空の候補",
  category: "person_words",
  include_in_record: true,
};

function response(candidates: DraftCandidate[]): DraftUpdateResponse {
  return { draft_candidates: candidates, current_stage: "review" };
}

function deferred() {
  let resolve!: (value: DraftUpdateResponse) => void;
  const promise = new Promise<DraftUpdateResponse>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function unloadIsBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function editText(text: string) {
  return (current: DraftCandidate[]) =>
    current.map((candidate) => ({ ...candidate, text }));
}

beforeEach(() => {
  saveMock.mockReset();
  getIdToken.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDraftAutosave", () => {
  it("最後の修正から1000ms後に候補一覧を保存する", async () => {
    vi.useFakeTimers();
    saveMock.mockImplementation(async (_t, _s, value) => response(value));
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );

    act(() => result.current.updateCandidates(editText("修正した候補")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(saveMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(saveMock).toHaveBeenCalledWith("test-token", "s1", [
      { ...CANDIDATE, text: "修正した候補" },
    ]);
    expect(result.current.saveStatus).toBe("saved");
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it("取得済みの候補と、保存へ送った候補のdraft_idを返す(送信に失敗しても含める)", async () => {
    saveMock.mockRejectedValue(new Error("network"));
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );
    expect([...result.current.submittedDraftIds]).toEqual([CANDIDATE.draft_id]);

    const added: DraftCandidate = {
      draft_id: "550e8400-e29b-41d4-a716-446655440009",
      text: "",
      category: "uncertain",
      include_in_record: false,
    };
    act(() =>
      result.current.updateCandidates((current) => [...current, added]),
    );
    expect(result.current.submittedDraftIds.has(added.draft_id)).toBe(false);

    act(() =>
      result.current.updateCandidates((current) =>
        current.map((candidate) =>
          candidate.draft_id === added.draft_id
            ? { ...candidate, text: "架空の追加" }
            : candidate,
        ),
      ),
    );
    await act(async () => {
      await result.current.flush().catch(() => {});
    });

    expect(result.current.submittedDraftIds.has(added.draft_id)).toBe(true);
  });

  it("変更がなければ保存しない", async () => {
    vi.useFakeTimers();
    renderHook(() => useDraftAutosave("s1", [CANDIDATE], getIdToken));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(saveMock).not.toHaveBeenCalled();
  });

  it("text不正の候補があれば自動保存せず、flushはDraftValidationErrorを投げる", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );

    act(() => result.current.updateCandidates(editText("   ")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(saveMock).not.toHaveBeenCalled();
    expect(result.current.hasUnsavedChanges).toBe(true);

    await expect(result.current.flush()).rejects.toBeInstanceOf(
      DraftValidationError,
    );
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("uncertainのまま記録に残す候補も途中保存できる", async () => {
    saveMock.mockImplementation(async (_t, _s, value) => response(value));
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );

    act(() =>
      result.current.updateCandidates((current) =>
        current.map((candidate) => ({ ...candidate, category: "uncertain" })),
      ),
    );
    await act(async () => {
      await result.current.flush();
    });

    expect(saveMock).toHaveBeenCalledWith("test-token", "s1", [
      { ...CANDIDATE, category: "uncertain", include_in_record: true },
    ]);
  });

  it("保存中に編集してもPATCHを直列化し、最新内容まで保存してからflushを終える", async () => {
    const first = deferred();
    saveMock
      .mockReturnValueOnce(first.promise)
      .mockImplementation(async (_t, _s, value) => response(value));
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );

    act(() => result.current.updateCandidates(editText("1回目")));
    const flushing = result.current.flush();
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));

    act(() => result.current.updateCandidates(editText("2回目")));
    expect(saveMock).toHaveBeenCalledTimes(1);

    first.resolve(response([{ ...CANDIDATE, text: "1回目" }]));
    await act(async () => {
      await flushing;
    });

    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock.mock.calls[1][2]).toEqual([
      { ...CANDIDATE, text: "2回目" },
    ]);
    expect(result.current.candidates[0].text).toBe("2回目");
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it("保存に失敗しても編集中の内容を保持し、再保存できる", async () => {
    saveMock
      .mockRejectedValueOnce(
        new ApiError(0, "NETWORK_ERROR", "通信に失敗しました。", null, null),
      )
      .mockImplementation(async (_t, _s, value) => response(value));
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );

    act(() => result.current.updateCandidates(editText("失敗する編集")));
    await act(async () => {
      await expect(result.current.flush()).rejects.toBeInstanceOf(ApiError);
    });
    expect(result.current.saveStatus).toBe("error");
    expect(result.current.candidates[0].text).toBe("失敗する編集");
    expect(result.current.hasUnsavedChanges).toBe(true);

    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.saveStatus).toBe("saved");
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it.each([
    [404, "NOT_FOUND", "notFound"],
    [409, "INVALID_STAGE", "stageChanged"],
    [409, "FREE_PERSON_SELECTION_REQUIRED", "planRestricted"],
    [403, "FAMILY_PLAN_REQUIRED", "planRestricted"],
  ] as const)(
    "%s %sでは以降の保存を止め、理由を返す",
    async (status, code, reason) => {
      saveMock.mockRejectedValue(
        new ApiError(status, code, "error", null, null),
      );
      const { result } = renderHook(() =>
        useDraftAutosave("s1", [CANDIDATE], getIdToken),
      );

      act(() => result.current.updateCandidates(editText("編集")));
      await act(async () => {
        await expect(result.current.flush()).rejects.toBeInstanceOf(ApiError);
      });
      expect(result.current.blockedReason).toBe(reason);

      act(() => result.current.updateCandidates(editText("さらに編集")));
      await act(async () => {
        await expect(result.current.flush()).rejects.toBeInstanceOf(ApiError);
      });
      expect(saveMock).toHaveBeenCalledTimes(1);
    },
  );

  it("未保存の変更がある間はページ離脱を警告し、discard後は警告しない", async () => {
    const { result } = renderHook(() =>
      useDraftAutosave("s1", [CANDIDATE], getIdToken),
    );
    expect(unloadIsBlocked()).toBe(false);

    act(() => result.current.updateCandidates(editText("")));
    expect(unloadIsBlocked()).toBe(true);

    act(() => result.current.discard());
    expect(unloadIsBlocked()).toBe(false);
  });
});
