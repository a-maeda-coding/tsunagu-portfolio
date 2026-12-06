import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageLayout } from "./PageLayout";

describe("PageLayout", () => {
  it("子要素を表示する", () => {
    render(
      <PageLayout>
        <p>ページ内容</p>
      </PageLayout>,
    );

    expect(screen.getByText("ページ内容")).toBeInTheDocument();
  });

  it("追加のclassNameを適用する", () => {
    render(
      <PageLayout className="gap-8">
        <p>ページ内容</p>
      </PageLayout>,
    );

    expect(screen.getByRole("main")).toHaveClass("gap-8");
  });
});
