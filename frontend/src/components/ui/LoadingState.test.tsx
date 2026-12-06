import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoadingState } from "./LoadingState";

describe("LoadingState", () => {
  it("デフォルトの読み込みメッセージを表示する", () => {
    render(<LoadingState />);

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中です...");
  });

  it("指定したメッセージを表示する", () => {
    render(<LoadingState message="データを取得しています..." />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "データを取得しています...",
    );
  });
});
