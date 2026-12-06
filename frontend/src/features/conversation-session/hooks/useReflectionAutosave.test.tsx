import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { ReflectionUpdateResponse } from "@/types/api/conversation-sessions";

import { saveConversationReflection } from "../api";
import { useReflectionAutosave } from "./useReflectionAutosave";

vi.mock("../api", () => ({ saveConversationReflection: vi.fn() }));

const saveMock = vi.mocked(saveConversationReflection);
const getIdToken = vi.fn().mockResolvedValue("test-token");

function response(note: string): ReflectionUpdateResponse {
  return { id: "s1", conversation_note: note, current_stage: "reflection" };
}

function deferred() {
  let resolve!: (value: ReflectionUpdateResponse) => void;
  const promise = new Promise<ReflectionUpdateResponse>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function unloadIsBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  saveMock.mockReset();
  getIdToken.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useReflectionAutosave", () => {
  it("原文競合後は古い内容を自動保存・手動保存しない", async () => {
    vi.useFakeTimers();

    const { result } = renderHook(() =>
      useReflectionAutosave("s1", "保存済みの原文", getIdToken),
    );

    act(() => {
      result.current.blockNoteConflict();
      result.current.updateNote("古い原文の変更");
    });

    expect(result.current.blockedReason).toBe("noteChanged");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    expect(saveMock).not.toHaveBeenCalled();

    await expect(result.current.flush()).rejects.toThrow(
      "CONVERSATION_NOTE_CHANGED",
    );

    expect(saveMock).not.toHaveBeenCalled();
    expect(result.current.note).toBe("古い原文の変更");
  });

  it("最終入力から1000ms後に原文を保存する", async () => {
    vi.useFakeTimers();
    saveMock.mockResolvedValue(response("原文"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("原文"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(saveMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(saveMock).toHaveBeenCalledWith("test-token", "s1", "原文");
    expect(result.current.saveStatus).toBe("saved");
  });

  it("保存中に編集してもPATCHを直列化し、古い応答で入力を上書きしない", async () => {
    const first = deferred();
    const second = deferred();
    saveMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("古い原文"));
    const firstFlush = result.current.flush();
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));

    act(() => result.current.updateNote("新しい原文"));
    const secondFlush = result.current.flush();
    expect(saveMock).toHaveBeenCalledTimes(1);

    await act(async () => first.resolve(response("古い原文")));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
    expect(saveMock).toHaveBeenLastCalledWith("test-token", "s1", "新しい原文");
    expect(result.current.note).toBe("新しい原文");

    await act(async () => second.resolve(response("新しい原文")));
    await act(async () => Promise.all([firstFlush, secondFlush]));
    expect(result.current.saveStatus).toBe("saved");
  });

  it("保存失敗でも入力を保持し、再保存できる", async () => {
    vi.useFakeTimers();
    saveMock
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(response("保持する原文"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("保持する原文"));
    await act(async () => {
      await expect(result.current.flush()).rejects.toThrow("network");
    });
    expect(result.current.note).toBe("保持する原文");
    expect(result.current.saveStatus).toBe("error");
    expect(unloadIsBlocked()).toBe(true);

    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenCalledTimes(1);

    await act(async () => result.current.flush());
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(result.current.saveStatus).toBe("saved");
    expect(unloadIsBlocked()).toBe(false);
  });

  it("入力が続く間は待ち時間をリセットし、最後の入力だけ保存する", async () => {
    vi.useFakeTimers();
    saveMock.mockResolvedValue(response("追記後"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("入力途中"));
    await act(async () => vi.advanceTimersByTimeAsync(900));
    act(() => result.current.updateNote("追記後"));
    await act(async () => vi.advanceTimersByTimeAsync(999));
    expect(saveMock).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(saveMock).toHaveBeenCalledExactlyOnceWith(
      "test-token",
      "s1",
      "追記後",
    );
  });

  it("自動保存中の再編集も、最後の入力から1000ms待って保存する", async () => {
    vi.useFakeTimers();
    const first = deferred();
    saveMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(response("追記後"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("保存中の原文"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.updateNote("追記後"));
    await act(async () => first.resolve(response("保存中の原文")));
    await act(async () => vi.advanceTimersByTimeAsync(999));
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(result.current.note).toBe("追記後");
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith("test-token", "s1", "追記後");
  });

  it("先行保存の完了待ち中に再編集した場合、古い自動保存予約を送信しない", async () => {
    vi.useFakeTimers();
    const first = deferred();
    saveMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(response("最新"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("最初"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.updateNote("待機中"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenCalledTimes(1);
    act(() => result.current.updateNote("最新"));
    await act(async () => first.resolve(response("最初")));
    await act(async () => vi.advanceTimersByTimeAsync(999));
    expect(saveMock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith("test-token", "s1", "最新");
  });

  it("先行保存が失敗しても、その後に入力した原文を自動保存する", async () => {
    vi.useFakeTimers();
    let rejectFirst!: (reason: Error) => void;
    const first = new Promise<ReflectionUpdateResponse>((_resolve, reject) => {
      rejectFirst = reject;
    });
    saveMock
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(response("貼り付けた原文"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("先の原文"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenCalledTimes(1);

    act(() => result.current.updateNote("貼り付けた原文"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenCalledTimes(1);

    await act(async () => rejectFirst(new Error("network")));
    await act(async () => Promise.resolve());
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith(
      "test-token",
      "s1",
      "貼り付けた原文",
    );
    expect(result.current.note).toBe("貼り付けた原文");
    expect(result.current.saveStatus).toBe("saved");
  });

  it("先行保存が失敗しても、あとで再開する操作は最新の原文を保存する", async () => {
    let rejectFirst!: (reason: Error) => void;
    const first = new Promise<ReflectionUpdateResponse>((_resolve, reject) => {
      rejectFirst = reject;
    });
    saveMock
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(response("最新の原文"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("先の原文"));
    const firstFlush = result.current.flush();
    const firstFailure = expect(firstFlush).rejects.toThrow("network");
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    act(() => result.current.updateNote("最新の原文"));
    const latestFlush = result.current.flush();

    await act(async () => rejectFirst(new Error("network")));
    await firstFailure;
    await act(async () => latestFlush);
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith("test-token", "s1", "最新の原文");
    expect(result.current.saveStatus).toBe("saved");
  });

  it("先行保存が404で失敗した場合は後続の入力を送信しない", async () => {
    vi.useFakeTimers();
    let rejectFirst!: (reason: ApiError) => void;
    const first = new Promise<ReflectionUpdateResponse>((_resolve, reject) => {
      rejectFirst = reject;
    });
    saveMock.mockReturnValueOnce(first);
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("先の原文"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.updateNote("後続の原文"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    await act(async () =>
      rejectFirst(new ApiError(404, "NOT_FOUND", "test", null, null)),
    );
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(result.current.blockedReason).toBe("notFound");
    expect(result.current.note).toBe("後続の原文");
  });

  it("800文字超過は自動保存せず、800文字に直すと保存できる", async () => {
    vi.useFakeTimers();
    const allowed = "🌱".repeat(800);
    saveMock.mockResolvedValue(response(allowed));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote(`${allowed}🌱`));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).not.toHaveBeenCalled();
    act(() => result.current.updateNote(allowed));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenCalledExactlyOnceWith(
      "test-token",
      "s1",
      allowed,
    );
  });

  it("保存中に元の文へ戻しても、最後の入力から1000ms後に元の文を保存する", async () => {
    vi.useFakeTimers();
    const first = deferred();
    saveMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(response("元の文"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", "元の文", getIdToken),
    );

    act(() => result.current.updateNote("編集した文"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.updateNote("元の文"));
    expect(unloadIsBlocked()).toBe(true);
    await act(async () => first.resolve(response("編集した文")));
    await act(async () => vi.advanceTimersByTimeAsync(999));
    expect(saveMock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith("test-token", "s1", "元の文");
    expect(result.current.saveStatus).toBe("saved");
    expect(unloadIsBlocked()).toBe(false);
  });

  it("即時保存中に800文字を超えた場合は追送せず、最新の入力を保持する", async () => {
    const first = deferred();
    saveMock.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("保存可能"));
    const saving = result.current.flush();
    const rejected = expect(saving).rejects.toThrow(
      "CONVERSATION_NOTE_TOO_LONG",
    );
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    act(() => result.current.updateNote("あ".repeat(801)));
    await act(async () => {
      first.resolve(response("保存可能"));
      await rejected;
    });
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(result.current.note).toHaveLength(801);
    expect(result.current.saveStatus).toBe("error");
  });

  it("画面を離れた後は、待機していた自動保存を追加送信しない", async () => {
    vi.useFakeTimers();
    const first = deferred();
    saveMock.mockReturnValueOnce(first.promise);
    const { result, unmount } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("最初"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.updateNote("待機中"));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    unmount();
    await act(async () => first.resolve(response("最初")));
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  it("画面を離れた明示保存は追送せず、再開後に保存した原文を上書きしない", async () => {
    const first = deferred();
    saveMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(response("再開後の原文"));
    const previous = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => previous.result.current.updateNote("先の原文"));
    const firstFlush = previous.result.current.flush();
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    act(() => previous.result.current.updateNote("離脱前の追記"));
    const laterFlush = previous.result.current.flush();
    previous.unmount();

    const resumed = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );
    act(() => resumed.result.current.updateNote("再開後の原文"));
    const resumedFlush = resumed.result.current.flush();
    expect(saveMock).toHaveBeenCalledTimes(1);

    await act(async () => first.resolve(response("先の原文")));
    await act(async () => {
      expect(await resumedFlush).toBe(true);
    });

    expect(await firstFlush).toBe(false);
    expect(await laterFlush).toBe(false);
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith(
      "test-token",
      "s1",
      "再開後の原文",
    );
    expect(resumed.result.current.note).toBe("再開後の原文");
  });

  it("明示保存のToken取得中に離れたらPATCHを送らない", async () => {
    let resolveToken!: (value: string) => void;
    getIdToken.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveToken = resolve;
      }),
    );
    const { result, unmount } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    act(() => result.current.updateNote("未保存の原文"));
    const flush = result.current.flush();
    unmount();
    await act(async () => resolveToken("test-token"));

    expect(await flush).toBe(false);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("未保存・保存中だけ再読み込みを警告し、警告の発火自体では保存しない", async () => {
    vi.useFakeTimers();
    const first = deferred();
    saveMock.mockReturnValueOnce(first.promise);
    const { result, unmount } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );

    expect(unloadIsBlocked()).toBe(false);
    act(() => result.current.updateNote("原文"));
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(unloadIsBlocked()).toBe(true);
    expect(saveMock).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.saveStatus).toBe("saving");
    expect(unloadIsBlocked()).toBe(true);
    expect(saveMock).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve(response("原文")));
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(unloadIsBlocked()).toBe(false);

    act(() => result.current.updateNote("別の未保存文"));
    expect(unloadIsBlocked()).toBe(true);
    unmount();
    expect(unloadIsBlocked()).toBe(false);
  });

  it("800文字超過も警告し、送信前に保存済みの文へ戻せば警告を解除する", () => {
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", "元の文", getIdToken),
    );
    act(() => result.current.updateNote("あ".repeat(801)));
    expect(unloadIsBlocked()).toBe(true);
    act(() => result.current.updateNote("元の文"));
    expect(unloadIsBlocked()).toBe(false);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("明示した破棄では警告を解除し、予約されていた保存も送信しない", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", null, getIdToken),
    );
    act(() => result.current.updateNote("未保存"));
    expect(unloadIsBlocked()).toBe(true);
    act(() => result.current.discard());
    expect(unloadIsBlocked()).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("通信結果が不明な保存失敗後は、元の文へ戻しても保存成功まで警告する", async () => {
    vi.useFakeTimers();
    saveMock
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(response("元の文"));
    const { result } = renderHook(() =>
      useReflectionAutosave("s1", "元の文", getIdToken),
    );
    act(() => result.current.updateNote("変更"));
    await act(async () => {
      await expect(result.current.flush()).rejects.toThrow("network");
    });
    act(() => result.current.updateNote("元の文"));
    expect(unloadIsBlocked()).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(saveMock).toHaveBeenLastCalledWith("test-token", "s1", "元の文");
    expect(unloadIsBlocked()).toBe(false);
  });

  it.each([
    [404, "NOT_FOUND", "notFound"],
    [409, "INVALID_STAGE", "stageChanged"],
    [409, "FREE_PERSON_SELECTION_REQUIRED", "planRestricted"],
    [403, "FAMILY_PLAN_REQUIRED", "planRestricted"],
  ] as const)(
    "%sで保存先が使えなくなった後は再編集・即時保存でも再送しない",
    async (status, code, reason) => {
      vi.useFakeTimers();
      const error = new ApiError(status, code, "test", null, null);
      saveMock.mockRejectedValueOnce(error);
      const { result } = renderHook(() =>
        useReflectionAutosave("s1", null, getIdToken),
      );
      act(() => result.current.updateNote("未保存"));
      await act(async () => {
        await expect(result.current.flush()).rejects.toBe(error);
      });
      expect(result.current.blockedReason).toBe(reason);
      act(() => result.current.updateNote("編集を続ける"));
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      await act(async () => {
        await expect(result.current.flush()).rejects.toBe(error);
      });
      expect(saveMock).toHaveBeenCalledTimes(1);
      expect(result.current.note).toBe("編集を続ける");
      expect(unloadIsBlocked()).toBe(true);
    },
  );
});
