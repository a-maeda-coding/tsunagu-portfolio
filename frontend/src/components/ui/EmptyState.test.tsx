import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("デフォルトの空状態メッセージを表示する", () => {
    render(<EmptyState />);

    expect(screen.getByText("表示する内容がありません")).toBeInTheDocument();

    expect(
      screen.getByText("まだデータが登録されていません。"),
    ).toBeInTheDocument();
  });

  it("指定した空状態メッセージを表示する", () => {
    render(
      <EmptyState
        title="履歴がありません"
        message="まだ会話履歴はありません。"
      />,
    );

    expect(screen.getByText("履歴がありません")).toBeInTheDocument();
    expect(screen.getByText("まだ会話履歴はありません。")).toBeInTheDocument();
  });
});
