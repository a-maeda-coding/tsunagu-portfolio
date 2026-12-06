import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { IconBadge } from "./IconBadge";
import { Illustration, IllustrationSpace } from "./Illustration";
import { Logo } from "./Logo";

describe("Logo", () => {
  it("飾りとして扱い、支援技術には読ませない", () => {
    const { getByTestId } = render(<Logo />);

    expect(getByTestId("logo")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Illustration", () => {
  it.each([
    "bubbles",
    "tree",
    "house",
    "people",
    "coin",
    "key",
    "bud",
    "stars",
    "signpost",
    "book",
    "hourglass",
    "pen",
  ] as const)("%sは、飾りとして扱い、支援技術には読ませない", (name) => {
    const { container } = render(<Illustration name={name} />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("data-illustration", name);
  });

  it("名前を指定しないときは、吹き出しを表示する", () => {
    const { container } = render(<Illustration />);

    expect(container.querySelector("svg")).toHaveAttribute(
      "data-illustration",
      "bubbles",
    );
  });

  it("文字を含まない(画面の文字に影響しない)", () => {
    const { container } = render(<Illustration name="house" />);

    expect(container).toHaveTextContent("");
  });
});

describe("IconBadge", () => {
  it.each([
    "talk",
    "note",
    "link",
    "user",
    "switch",
    "card",
    "logout",
  ] as const)("%sは、飾りとして扱い、支援技術には読ませない", (icon) => {
    const { container } = render(<IconBadge icon={icon} tone="coral" />);

    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild).toHaveAttribute("data-icon", icon);
  });

  it.each([
    ["coral", "bg-coral-light"],
    ["mustard", "bg-mustard-light"],
    ["sage", "bg-sage-light"],
  ] as const)("%sは、対応する淡い背景色を使う", (tone, backgroundClass) => {
    const { container } = render(<IconBadge icon="talk" tone={tone} />);

    expect(container.firstElementChild).toHaveClass(backgroundClass);
  });
});

describe("IllustrationSpace", () => {
  it("残りの高さの中央にイラストを置く", () => {
    const { container } = render(<IllustrationSpace name="tree" />);

    expect(container.firstElementChild).toHaveClass(
      "flex-1",
      "items-center",
      "justify-center",
    );
    expect(container.querySelector("svg")).toHaveAttribute(
      "data-illustration",
      "tree",
    );
  });
});
