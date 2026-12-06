import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MenuDrawer } from "./MenuDrawer";

describe("MenuDrawer", () => {
  it("openがfalseのとき表示しない", () => {
    render(<MenuDrawer open={false} onClose={() => {}} />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("メニュー項目を表示する", () => {
    render(<MenuDrawer open={true} onClose={() => {}} />);

    // 項目名は読点の位置で分けて表示するため、ボタンの名前で探す
    expect(
      screen.getByRole("button", {
        name: "人生会議（ACP）と、このアプリについて",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "お話しする方のプロフィールを編集" }),
    ).toBeInTheDocument();
    expect(screen.getByText("記録を見る方を切り替える")).toBeInTheDocument();
    expect(screen.getByText("プランを確認する")).toBeInTheDocument();
    expect(screen.getByText("ログアウト")).toBeInTheDocument();
  });

  it("スマートフォンでは全幅、sm以上では右Drawer幅で表示する", () => {
    render(<MenuDrawer open={true} onClose={() => {}} />);

    expect(screen.getByRole("dialog", { name: "メニュー・設定" })).toHaveClass(
      "w-full",
      "sm:max-w-sm",
    );
  });

  it("閉じるボタンでonCloseを実行する", () => {
    const onClose = vi.fn();

    render(<MenuDrawer open={true} onClose={onClose} />);

    const closeButton = screen.getByRole("button", {
      name: "メニューを閉じる",
    });

    expect(closeButton).toHaveClass("h-12", "w-12");
    expect(closeButton.querySelector("svg")).toHaveClass("h-6", "w-6");

    fireEvent.click(closeButton);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("各メニューの処理を実行できる", () => {
    const onAbout = vi.fn();
    const onEditProfile = vi.fn();
    const onSwitchPerson = vi.fn();
    const onPlan = vi.fn();
    const onLogout = vi.fn();

    render(
      <MenuDrawer
        open={true}
        onClose={() => {}}
        onAbout={onAbout}
        onEditProfile={onEditProfile}
        onSwitchPerson={onSwitchPerson}
        onPlan={onPlan}
        onLogout={onLogout}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "人生会議（ACP）と、このアプリについて",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "お話しする方のプロフィールを編集" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "記録を見る方を切り替える" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "プランを確認する" }));
    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(onAbout).toHaveBeenCalledTimes(1);
    expect(onEditProfile).toHaveBeenCalledTimes(1);
    expect(onSwitchPerson).toHaveBeenCalledTimes(1);
    expect(onPlan).toHaveBeenCalledTimes(1);
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
