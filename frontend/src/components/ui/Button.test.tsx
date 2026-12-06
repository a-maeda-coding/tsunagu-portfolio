import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button, getButtonClassName } from "./Button";

describe("Button", () => {
  it("子要素を表示する", () => {
    render(<Button>保存する</Button>);

    expect(
      screen.getByRole("button", { name: "保存する" }),
    ).toBeInTheDocument();
  });

  it("disabled指定時に無効になる", () => {
    render(<Button disabled>保存する</Button>);

    expect(screen.getByRole("button", { name: "保存する" })).toBeDisabled();
  });

  it("クリックするとonClickが呼ばれ、無効のときは呼ばれない", () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>保存する</Button>);

    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} disabled>
        保存する
      </Button>,
    );
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("指定がなければ、主要操作(primary)の見た目になる", () => {
    render(<Button>保存する</Button>);

    const button = screen.getByRole("button", { name: "保存する" });
    expect(button).toHaveClass("bg-primary", "text-on-primary");
    expect(button).not.toHaveClass("border-2");
  });

  it('variant="primary"は、指定なしと同じ見た目になる', () => {
    render(
      <>
        <Button>既定</Button>
        <Button variant="primary">明示</Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "明示" }).className).toBe(
      screen.getByRole("button", { name: "既定" }).className,
    );
  });

  it('variant="secondary"は、塗りつぶしではなく枠線の見た目になる', () => {
    render(<Button variant="secondary">修正する</Button>);

    const button = screen.getByRole("button", { name: "修正する" });
    expect(button).toHaveClass(
      "border-2",
      "border-accent-border",
      "bg-surface",
    );
    expect(button).not.toHaveClass("bg-primary");
  });

  it('variant="danger"は、取消などの確認用に、危険色の塗りつぶしになる', () => {
    render(<Button variant="danger">記録を取り消す</Button>);

    const button = screen.getByRole("button", { name: "記録を取り消す" });
    expect(button).toHaveClass("bg-danger", "hover:bg-danger-hover");
    // 大きさ・太さは、ほかのボタンと同じ
    expect(button).toHaveClass("min-h-14", "text-lg", "font-bold");
    expect(button).not.toHaveClass("bg-primary");
  });

  it("主要と補助は、色だけでなく、枠線の有無という形でも区別できる", () => {
    render(
      <>
        <Button>保存する</Button>
        <Button variant="secondary">修正する</Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "保存する" })).not.toHaveClass(
      "border-2",
    );
    expect(screen.getByRole("button", { name: "修正する" })).toHaveClass(
      "border-2",
    );
  });

  it.each(["primary", "secondary"] as const)(
    "%sでも、無効のときは操作できない見た目(半透明・カーソル)になる",
    (variant) => {
      render(
        <Button variant={variant} disabled>
          保存する
        </Button>,
      );

      expect(screen.getByRole("button", { name: "保存する" })).toHaveClass(
        "disabled:cursor-not-allowed",
        "disabled:opacity-50",
      );
    },
  );

  it('size="compact"は、通常より小さい(高さ40px)大きさになる', () => {
    render(
      <>
        <Button>通常</Button>
        <Button size="compact">小さい</Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "小さい" })).toHaveClass(
      "min-h-10",
      "text-base",
    );
    expect(screen.getByRole("button", { name: "小さい" })).not.toHaveClass(
      "min-h-14",
    );
    expect(screen.getByRole("button", { name: "通常" })).toHaveClass(
      "min-h-14",
    );
  });

  it("追加のclassNameは、見た目のclassに加えて付く", () => {
    render(
      <Button variant="secondary" className="w-full">
        修正する
      </Button>,
    );

    expect(screen.getByRole("button", { name: "修正する" })).toHaveClass(
      "w-full",
      "border-2",
    );
  });
});

describe("getButtonClassName", () => {
  // classを空白で分け、名前が丸ごと一致するかで調べる
  // (文字列の一部一致だと、hover:bg-primary-lightにも反応してしまう)
  const classesOf = (variant?: "primary" | "secondary") =>
    getButtonClassName(variant).split(" ");

  it("指定がなければprimaryのclassを返す", () => {
    expect(getButtonClassName()).toBe(getButtonClassName("primary"));
    expect(classesOf()).toContain("bg-primary");
  });

  it("secondaryは、枠線のclassを返す(Linkをボタンのように見せる場合に使う)", () => {
    expect(classesOf("secondary")).toContain("border-accent-border");
    expect(classesOf("secondary")).not.toContain("bg-primary");
  });

  it("どちらも、タップしやすい大きさ(高さ56px以上・18pxの太字)を持つ", () => {
    for (const variant of ["primary", "secondary"] as const) {
      expect(classesOf(variant)).toEqual(
        expect.arrayContaining(["min-h-14", "text-lg", "font-bold"]),
      );
    }
  });
});
