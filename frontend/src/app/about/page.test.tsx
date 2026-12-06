import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import AboutPage from "./page";

describe("UI-020 人生会議（ACP）と、このアプリについて", () => {
  it("ACPとアプリについての説明を表示する", () => {
    render(<AboutPage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "人生会議（ACP）と、このアプリについて",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "人生会議（ACP）とは",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "このアプリが支援すること",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "このアプリでできること",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "基本的な使い方",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "大切なこと",
      }),
    ).toBeInTheDocument();
  });

  it("アプリの責務と注意事項を表示する", () => {
    render(<AboutPage />);

    expect(
      screen.getByText(/AIがご本人の意思を決めるのではなく/),
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        /医療判断や法的な意思表示・証明を行うものではありません/,
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/現在の気持ちを改めて確認してください/),
    ).toBeInTheDocument();
  });

  it("本人ホームへ戻る導線を表示する", () => {
    render(<AboutPage />);

    expect(screen.getByRole("link", { name: "ホームへ戻る" })).toHaveAttribute(
      "href",
      "/home",
    );
  });
});
