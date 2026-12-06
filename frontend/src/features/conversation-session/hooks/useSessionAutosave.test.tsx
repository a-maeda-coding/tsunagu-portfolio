import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useSessionAutosave } from "./useSessionAutosave";

// 振り返り原文・整理候補の個別の挙動は、それぞれのhookのテストで確認する。
// ここでは共通処理だけが持つ挙動を確認する

const getIdToken = vi.fn().mockResolvedValue("test-token");

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(kind: string, save: (...args: unknown[]) => Promise<unknown>) {
  return renderHook(() =>
    useSessionAutosave<string>({
      kind,
      sessionId: "s1",
      initialValue: "",
      getIdToken,
      save,
      isEqual: (a, b) => a === b,
      validate: () => null,
    }),
  );
}

describe("useSessionAutosave", () => {
  it("保存先(kind)が違えば、同じsessionでも互いの保存完了を待たない", async () => {
    const reflectionSave = deferred();
    const saveReflection = vi.fn().mockReturnValue(reflectionSave.promise);
    const saveDraft = vi.fn().mockResolvedValue(undefined);
    const reflection = setup("reflection", saveReflection);
    const draft = setup("draft", saveDraft);

    act(() => reflection.result.current.update("原文"));
    const reflectionFlush = reflection.result.current.flush();
    await waitFor(() => expect(saveReflection).toHaveBeenCalledTimes(1));

    act(() => draft.result.current.update("候補"));
    await act(async () => {
      await draft.result.current.flush();
    });
    expect(saveDraft).toHaveBeenCalledWith("test-token", "s1", "候補");

    reflectionSave.resolve();
    await act(async () => {
      await reflectionFlush;
    });
  });

  it("complete()の後は保存せず、未保存の表示も消す", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = setup("reflection", save);

    act(() => result.current.update("完了前の入力"));
    act(() => result.current.complete());

    await act(async () => {
      await result.current.flush();
    });
    expect(save).not.toHaveBeenCalled();
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(result.current.saveStatus).toBe("saved");
  });

  it("block()の後は保存せず、指定したErrorを投げる", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useSessionAutosave<string, "conflict">({
        kind: "reflection",
        sessionId: "s1",
        initialValue: "",
        getIdToken,
        save,
        isEqual: (a, b) => a === b,
        validate: () => null,
      }),
    );

    act(() => result.current.block("conflict", new Error("CONFLICT")));
    act(() => result.current.update("競合後の入力"));

    await expect(result.current.flush()).rejects.toThrow("CONFLICT");
    expect(save).not.toHaveBeenCalled();
    expect(result.current.blockedReason).toBe("conflict");
  });
});
