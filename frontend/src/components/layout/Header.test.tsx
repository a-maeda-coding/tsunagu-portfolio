import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Header } from "./Header";

describe("Header", () => {
  it("アプリ名を表示する", () => {
    render(<Header />);

    expect(screen.getByText("つなぐ")).toBeInTheDocument();
    expect(screen.queryByText("ACP支援アプリ")).not.toBeInTheDocument();
  });

  it("アプリ名の横に、ロゴを飾りとして表示する", () => {
    render(<Header />);

    expect(screen.getByTestId("logo")).toHaveAttribute("aria-hidden", "true");
  });
});
