import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PersonProfileForm } from "./PersonProfileForm";

function renderForm(
  props: Partial<React.ComponentProps<typeof PersonProfileForm>> = {},
) {
  const onSubmit = vi.fn();
  render(
    <PersonProfileForm
      submitLabel="登録する"
      submittingLabel="登録しています…"
      isSubmitting={false}
      errorMessage={null}
      onSubmit={onSubmit}
      {...props}
    />,
  );
  return { onSubmit };
}

function fillName(value: string) {
  fireEvent.change(screen.getByLabelText("この方の呼び名"), {
    target: { value },
  });
}

function selectRelationship(value: string) {
  fireEvent.change(screen.getByLabelText("あなたから見た、この方との関係"), {
    target: { value },
  });
}

describe("PersonProfileForm", () => {
  it("続柄の選択肢を、母・父・配偶者・その他の順に表示する", () => {
    renderForm();

    const options = screen
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual([
      "選択してください",
      "母",
      "父",
      "配偶者",
      "その他",
    ]);
  });

  it("入力が正しければ、前後の空白を除いた呼び名と続柄で送信する", () => {
    const { onSubmit } = renderForm();

    fillName("  花子  ");
    selectRelationship("mother");
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(onSubmit).toHaveBeenCalledWith({
      displayName: "花子",
      relationship: "mother",
    });
  });

  it("呼び名が空なら、エラーを表示して送信しない", () => {
    const { onSubmit } = renderForm();

    selectRelationship("mother");
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(
      screen.getByText("この方の呼び名を入力してください。"),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("呼び名が31文字以上なら、エラーを表示して送信しない", () => {
    const { onSubmit } = renderForm();

    fillName("あ".repeat(31));
    selectRelationship("mother");
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(
      screen.getByText("この方の呼び名は30文字以内で入力してください。"),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("続柄が未選択なら、エラーを表示して送信しない", () => {
    const { onSubmit } = renderForm();

    fillName("花子");
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(
      screen.getByText("あなたから見た、この方との関係を選択してください。"),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("エラーのあとも、入力した内容は残る", () => {
    renderForm();

    fillName("あ".repeat(31));
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(screen.getByLabelText("この方の呼び名")).toHaveValue(
      "あ".repeat(31),
    );
  });

  it("送信中は、入力欄とボタンを無効にして、二重送信を防ぐ", () => {
    renderForm({ isSubmitting: true });

    expect(screen.getByLabelText("この方の呼び名")).toBeDisabled();
    expect(
      screen.getByLabelText("あなたから見た、この方との関係"),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "登録しています…" }),
    ).toBeDisabled();
  });

  it("保存の失敗などのエラーメッセージを表示する", () => {
    renderForm({ errorMessage: "登録できませんでした。" });

    expect(screen.getByText("登録できませんでした。")).toBeInTheDocument();
  });

  it("初期値があれば、入力欄に表示する(編集モード用)", () => {
    renderForm({
      initialValues: { displayName: "花子", relationship: "spouse" },
    });

    expect(screen.getByLabelText("この方の呼び名")).toHaveValue("花子");
    expect(screen.getByLabelText("あなたから見た、この方との関係")).toHaveValue(
      "spouse",
    );
  });

  it("離脱操作(キャンセルなど)を表示する", () => {
    renderForm({ secondaryAction: <button type="button">キャンセル</button> });

    expect(
      screen.getByRole("button", { name: "キャンセル" }),
    ).toBeInTheDocument();
  });
});
