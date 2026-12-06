import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  ConversationCompletionProvider,
  useConversationCompletion,
} from "./ConversationCompletionProvider";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <ConversationCompletionProvider>{children}</ConversationCompletionProvider>
  );
}

describe("ConversationCompletionProvider", () => {
  it("最初は、保存結果を持たない", () => {
    const { result } = renderHook(() => useConversationCompletion(), {
      wrapper,
    });

    expect(result.current.completedRecordId).toBeNull();
  });

  it("保存の成功結果(記録ID)を保持し、消すと持たない状態へ戻る", () => {
    const { result } = renderHook(() => useConversationCompletion(), {
      wrapper,
    });

    act(() => result.current.markCompleted("r1"));
    expect(result.current.completedRecordId).toBe("r1");

    act(() => result.current.clearCompleted());
    expect(result.current.completedRecordId).toBeNull();
  });

  it("再描画しても、操作の関数は同じものを返す(取得処理を繰り返し動かさない)", () => {
    const { result, rerender } = renderHook(() => useConversationCompletion(), {
      wrapper,
    });
    const { markCompleted, clearCompleted } = result.current;

    act(() => result.current.markCompleted("r1"));
    rerender();

    expect(result.current.markCompleted).toBe(markCompleted);
    expect(result.current.clearCompleted).toBe(clearCompleted);
  });

  it("Provider(会話の画面の配下)がない場所で使うとエラーにする", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    function Probe() {
      useConversationCompletion();
      return <p>表示された</p>;
    }

    expect(() => render(<Probe />)).toThrow(
      "useConversationCompletion must be used within ConversationCompletionProvider.",
    );
    expect(screen.queryByText("表示された")).not.toBeInTheDocument();
    errorSpy.mockRestore();
  });
});
