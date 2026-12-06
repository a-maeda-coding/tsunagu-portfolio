import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AccentCard, AccentSection } from "./AccentCard";

describe("AccentCard", () => {
  it("内容を表示する", () => {
    render(
      <AccentCard tone="coral">
        <p>今日はどんな一日でしたか</p>
      </AccentCard>,
    );

    expect(screen.getByText("今日はどんな一日でしたか")).toBeInTheDocument();
  });

  it.each([
    ["coral", "border-coral", "bg-coral-light"],
    ["sage", "border-sage", "bg-sage-light"],
    ["mustard", "border-mustard", "bg-mustard-light"],
  ] as const)(
    "%sは、左の縦線と淡い背景に、対応する色を使う",
    (tone, borderClass, backgroundClass) => {
      render(
        <AccentCard tone={tone}>
          <p>内容</p>
        </AccentCard>,
      );

      expect(screen.getByText("内容").parentElement).toHaveClass(
        "border-l-4",
        borderClass,
        backgroundClass,
      );
    },
  );
});

describe("AccentSection", () => {
  it("見出しと内容を表示する", () => {
    render(
      <AccentSection title="おすすめの話しかけ方">
        <p>内容</p>
      </AccentSection>,
    );

    expect(
      screen.getByRole("heading", { name: "おすすめの話しかけ方" }),
    ).toBeInTheDocument();
    expect(screen.getByText("内容")).toBeInTheDocument();
  });

  it("見出し付きのまとまり(region)として、支援技術にも伝わる", () => {
    render(
      <AccentSection title="次の一歩">
        <p>内容</p>
      </AccentSection>,
    );

    expect(
      screen.getByRole("region", { name: "次の一歩" }),
    ).toBeInTheDocument();
  });

  it("複数並べても、それぞれの見出しで区別できる", () => {
    render(
      <>
        <AccentSection title="大切なことば">
          <p>A</p>
        </AccentSection>
        <AccentSection title="あなたの気づき">
          <p>B</p>
        </AccentSection>
      </>,
    );

    expect(
      screen.getByRole("region", { name: "大切なことば" }),
    ).toHaveTextContent("A");
    expect(
      screen.getByRole("region", { name: "あなたの気づき" }),
    ).toHaveTextContent("B");
  });
});
