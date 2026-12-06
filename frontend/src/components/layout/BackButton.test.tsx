import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BackButton } from "./BackButton";

const backMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    back: backMock,
  }),
}));

describe("BackButton", () => {
  beforeEach(() => {
    backMock.mockClear();
  });

  it("デフォルトのラベルを表示する", () => {
    render(<BackButton />);

    expect(screen.getByRole("button", { name: "戻る" })).toBeInTheDocument();
  });

  it("指定したラベルを表示する", () => {
    render(<BackButton label="プロフィールへ戻る" />);

    expect(
      screen.getByRole("button", { name: "プロフィールへ戻る" }),
    ).toBeInTheDocument();
  });

  it("クリックすると前の画面へ戻る", () => {
    render(<BackButton />);

    fireEvent.click(screen.getByRole("button", { name: "戻る" }));

    expect(backMock).toHaveBeenCalledTimes(1);
  });
});
