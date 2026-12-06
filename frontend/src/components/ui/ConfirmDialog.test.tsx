import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "./ConfirmDialog";

describe("ConfirmDialog", () => {
  it("openがfalseのとき表示しない", () => {
    render(
      <ConfirmDialog
        open={false}
        title="確認"
        message="実行しますか？"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("タイトルとメッセージを表示する", () => {
    render(
      <ConfirmDialog
        open={true}
        title="途中の会話を破棄しますか？"
        message="保存済みの途中会話は削除されます。"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: "途中の会話を破棄しますか？",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText("保存済みの途中会話は削除されます。"),
    ).toBeInTheDocument();
  });

  it("任意の確認項目を箇条書きで表示する", () => {
    render(
      <ConfirmDialog
        open={true}
        title="確認"
        message="次の場所で使われなくなります。"
        items={["記録一覧", "最近の大切なことば"]}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("list")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("記録一覧")).toBeVisible();
    expect(screen.getByText("最近の大切なことば")).toBeVisible();
  });

  it("危険操作の確認ボタンにはdanger色を使用する", () => {
    render(
      <ConfirmDialog
        open={true}
        title="確認"
        message="実行しますか？"
        confirmLabel="取り消す"
        confirmVariant="danger"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "取り消す" })).toHaveClass(
      "bg-danger",
      "hover:bg-danger-hover",
    );
  });

  it("確認ボタンでonConfirmを実行する", () => {
    const onConfirm = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="確認"
        message="実行しますか？"
        confirmLabel="破棄する"
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "破棄する" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("キャンセルボタンでonCancelを実行する", () => {
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="確認"
        message="実行しますか？"
        onConfirm={() => {}}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
