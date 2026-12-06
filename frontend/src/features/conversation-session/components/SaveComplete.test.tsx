import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SaveComplete } from "./SaveComplete";

const { mockUseCompletion, replaceMock, clearCompletedMock } = vi.hoisted(
  () => ({
    mockUseCompletion: vi.fn(),
    replaceMock: vi.fn(),
    clearCompletedMock: vi.fn(),
  }),
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("./ConversationCompletionProvider", () => ({
  useConversationCompletion: () => mockUseCompletion(),
}));

function setCompleted(recordId: string | null) {
  mockUseCompletion.mockReturnValue({
    completedRecordId: recordId,
    clearCompleted: clearCompletedMock,
  });
}

beforeEach(() => {
  mockUseCompletion.mockReset();
  replaceMock.mockReset();
  clearCompletedMock.mockReset();
});

describe("SaveComplete(UI-015)", () => {
  it("保存の成功結果があれば、保存が完了したことと、次の操作を表示する", () => {
    setCompleted("r1");

    render(<SaveComplete />);

    expect(
      screen.getByRole("heading", { name: "保存が完了しました" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("今回の会話を、記録として残しました。"),
    ).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("「記録を書き残した」ことを表す、ペンのイラストを、飾りとして表示する", () => {
    setCompleted("r1");

    render(<SaveComplete />);

    expect(
      document.querySelector('svg[data-illustration="pen"]'),
    ).toHaveAttribute("aria-hidden", "true");
  });

  it("「保存した記録を確認する」は、保存した記録の詳細へ進む", () => {
    setCompleted("r1");

    render(<SaveComplete />);

    expect(
      screen.getByRole("link", { name: "保存した記録を確認する" }),
    ).toHaveAttribute("href", "/records/r1");
  });

  it("「ホームへ戻る」は、本人ホームへ進む", () => {
    setCompleted("r1");

    render(<SaveComplete />);

    expect(screen.getByRole("link", { name: "ホームへ戻る" })).toHaveAttribute(
      "href",
      "/home",
    );
  });

  it("記録IDは、URLの一部として安全に組み立てる", () => {
    setCompleted("a/b");

    render(<SaveComplete />);

    expect(
      screen.getByRole("link", { name: "保存した記録を確認する" }),
    ).toHaveAttribute("href", "/records/a%2Fb");
  });

  it("表示を始めたら、保存結果をContextから消費して、古い結果を再利用させない", async () => {
    setCompleted("r1");

    render(<SaveComplete />);

    await waitFor(() => expect(clearCompletedMock).toHaveBeenCalled());
  });

  it("Contextが消えても、表示を始めたときの結果で、画面を保つ", () => {
    setCompleted("r1");
    const { rerender } = render(<SaveComplete />);

    setCompleted(null);
    rerender(<SaveComplete />);

    expect(
      screen.getByRole("heading", { name: "保存が完了しました" }),
    ).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("成功結果がなければ(直接アクセス・再読み込み・戻る操作)、保存完了を表示せず、記録一覧へ案内する", async () => {
    setCompleted(null);

    render(<SaveComplete />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/records"));
    expect(screen.queryByText("保存が完了しました")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "保存した記録を確認する" }),
    ).not.toBeInTheDocument();
  });
});
