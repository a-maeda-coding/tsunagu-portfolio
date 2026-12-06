import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ErrorState } from "./ErrorState";

describe("ErrorState", () => {
  it("デフォルトのエラー内容を表示する", () => {
    render(<ErrorState />);

    expect(screen.getByRole("alert")).toHaveTextContent("エラーが発生しました");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "時間をおいて、もう一度お試しください。",
    );
  });

  it("指定したエラー内容を表示する", () => {
    render(
      <ErrorState
        title="保存できませんでした"
        message="入力内容をご確認ください。"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("保存できませんでした");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "入力内容をご確認ください。",
    );
  });
});
