import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Home from "./page";

describe("UI-001 トップ", () => {
  it("トップ画面の主要な説明を表示する", () => {
    render(<Home />);

    expect(screen.getByText("人生会議（ACP）")).toBeInTheDocument();

    expect(
      screen.getByText(/ご本人とこれからのことを話したい/),
    ).toBeInTheDocument();

    expect(
      screen.getByText("AIを活用して、ご本人との対話を一歩後ろから支えます。"),
    ).toBeInTheDocument();

    expect(screen.getByText(/話すきっかけを見つける/)).toBeInTheDocument();

    expect(
      screen.getByText(/何気ない会話から生まれた「大切なことば」を残す/),
    ).toBeInTheDocument();
  });

  it("会員登録とログインへの導線を表示する", () => {
    render(<Home />);

    expect(screen.getByRole("link", { name: "はじめる" })).toHaveAttribute(
      "href",
      "/signup",
    );

    expect(screen.getByRole("link", { name: "ログイン" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("UI-020への直接導線を表示しない", () => {
    render(<Home />);

    expect(
      screen.queryByRole("link", {
        name: "人生会議（ACP）と、このアプリについて",
      }),
    ).not.toBeInTheDocument();
  });
});
