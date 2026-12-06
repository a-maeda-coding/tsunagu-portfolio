import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Header } from "./Header";
import { HeaderAction } from "./HeaderAction";

describe("HeaderAction", () => {
  it("ヘッダーがあるときは、ヘッダーの右端(差し込み口)に表示する", () => {
    render(
      <>
        <Header />
        <main>
          <HeaderAction>
            <button type="button">メニュー</button>
          </HeaderAction>
        </main>
      </>,
    );

    const header = screen.getByRole("banner");
    expect(
      within(header).getByRole("button", { name: "メニュー" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).queryByRole("button", {
        name: "メニュー",
      }),
    ).not.toBeInTheDocument();
  });

  it("ヘッダーがない場面では、その場に表示する", () => {
    render(
      <main>
        <HeaderAction>
          <button type="button">メニュー</button>
        </HeaderAction>
      </main>,
    );

    expect(
      within(screen.getByRole("main")).getByRole("button", {
        name: "メニュー",
      }),
    ).toBeInTheDocument();
  });
});
