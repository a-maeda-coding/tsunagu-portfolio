import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AcpTheme } from "@/types/api/acp-masters";

import { ThemeSelection } from "./ThemeSelection";

// DB設計6.8の6テーマ。sort_orderの昇順と表示順の確認のため、あえて逆順で渡す
const THEMES: AcpTheme[] = [
  {
    id: 6,
    code: "theme_6",
    name: "信頼できる人・伝えておきたいこと",
    sort_order: 6,
  },
  {
    id: 5,
    code: "theme_5",
    name: "重い病気になったときに大切にしたいこと",
    sort_order: 5,
  },
  { id: 4, code: "theme_4", name: "これからの暮らし・過ごし方", sort_order: 4 },
  {
    id: 3,
    code: "theme_3",
    name: "これからの自分・これからやりたいこと",
    sort_order: 3,
  },
  { id: 2, code: "theme_2", name: "気がかり・心配なこと", sort_order: 2 },
  {
    id: 1,
    code: "theme_1",
    name: "大切にしていること・自分らしさ",
    sort_order: 1,
  },
];

function renderThemeSelection(
  props: Partial<Parameters<typeof ThemeSelection>[0]> = {},
) {
  const onSelect = vi.fn();
  const onRetry = vi.fn();
  render(
    <ThemeSelection
      status="ready"
      themes={THEMES}
      selectedThemeId={null}
      onSelect={onSelect}
      onRetry={onRetry}
      {...props}
    />,
  );
  return { onSelect, onRetry };
}

function themeNamesIn(region: HTMLElement): string[] {
  return within(region)
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
}

describe("ThemeSelection", () => {
  it("見出し「テーマ選択」を表示する", () => {
    renderThemeSelection();

    expect(
      screen.getByRole("heading", { level: 1, name: "テーマ選択" }),
    ).toBeInTheDocument();
  });

  it("4テーマと2テーマの2グループに分け、sort_order順に表示する", () => {
    renderThemeSelection();

    const daily = screen.getByRole("region", {
      name: "日常の中で話しやすいテーマから、少しずつ話してみましょう。",
    });
    const later = screen.getByRole("region", {
      name: "もう少し先のことについて話す",
    });

    expect(themeNamesIn(daily)).toEqual([
      "大切にしていること・自分らしさ",
      "気がかり・心配なこと",
      "これからの自分・これからやりたいこと",
      "これからの暮らし・過ごし方",
    ]);
    expect(themeNamesIn(later)).toEqual([
      "重い病気になったときに大切にしたいこと",
      "信頼できる人・伝えておきたいこと",
    ]);
  });

  it("テーマ番号を表示しない", () => {
    renderThemeSelection();

    expect(document.body.textContent).not.toMatch(/[①②③④⑤⑥]/);
    for (const button of screen.getAllByRole("button")) {
      expect(button.textContent).not.toMatch(/^\s*\d/);
    }
  });

  it("⑤⑥のテーマもロックせず、最初から選択できる", () => {
    const { onSelect } = renderThemeSelection();

    fireEvent.click(
      screen.getByRole("button", {
        name: "重い病気になったときに大切にしたいこと",
      }),
    );

    expect(onSelect).toHaveBeenCalledWith(THEMES[1]);
  });

  it("選択中のテーマをaria-pressedで示す", () => {
    renderThemeSelection({ selectedThemeId: 2 });

    expect(
      screen.getByRole("button", { name: "気がかり・心配なこと" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "大切にしていること・自分らしさ" }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("読み込み中はテーマを表示しない", () => {
    renderThemeSelection({ status: "loading", themes: [] });

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("取得に失敗した場合は選択へ進めず、再取得できる", () => {
    const { onRetry } = renderThemeSelection({ status: "error", themes: [] });

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
