import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readLastSelectedPersonId } from "../last-selected-person";
import {
  SelectedPersonProvider,
  usePersonSelection,
  useSelectedPerson,
} from "./SelectedPersonProvider";

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

function signedInAs(uid: string) {
  mockUseAuth.mockReturnValue({ user: { uid } });
}

function Probe() {
  const selectedPersonId = useSelectedPerson();
  const { selectPerson, clearSelectedPerson } = usePersonSelection();

  return (
    <div>
      <p data-testid="selected">{selectedPersonId ?? "none"}</p>
      <button onClick={() => selectPerson("person-1")}>選ぶ</button>
      <button onClick={clearSelectedPerson}>クリア</button>
    </div>
  );
}

function renderProbe() {
  return render(
    <SelectedPersonProvider>
      <Probe />
    </SelectedPersonProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  mockUseAuth.mockReset();
});

describe("SelectedPersonProvider", () => {
  it("最初は未選択(null)である", () => {
    signedInAs("user-1");
    renderProbe();

    expect(screen.getByTestId("selected")).toHaveTextContent("none");
  });

  it("本人を選ぶと、選択中の本人IDになり、前回の本人としても保存される", () => {
    signedInAs("user-1");
    renderProbe();

    fireEvent.click(screen.getByText("選ぶ"));

    expect(screen.getByTestId("selected")).toHaveTextContent("person-1");
    expect(readLastSelectedPersonId()).toBe("person-1");
  });

  it("選択をクリアすると未選択に戻るが、前回の本人は消さない", () => {
    signedInAs("user-1");
    renderProbe();
    fireEvent.click(screen.getByText("選ぶ"));

    fireEvent.click(screen.getByText("クリア"));

    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(readLastSelectedPersonId()).toBe("person-1");
  });

  it("ログアウトすると未選択になるが、前回の本人は消さない", () => {
    signedInAs("user-1");
    const { rerender } = renderProbe();
    fireEvent.click(screen.getByText("選ぶ"));

    mockUseAuth.mockReturnValue({ user: null });
    rerender(
      <SelectedPersonProvider>
        <Probe />
      </SelectedPersonProvider>,
    );

    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(readLastSelectedPersonId()).toBe("person-1");
  });

  it("ログアウト後に同じアカウントで再ログインしても、以前の本人は復活しない", () => {
    signedInAs("user-1");
    const { rerender } = renderProbe();
    fireEvent.click(screen.getByText("選ぶ"));
    expect(screen.getByTestId("selected")).toHaveTextContent("person-1");

    mockUseAuth.mockReturnValue({ user: null });
    rerender(
      <SelectedPersonProvider>
        <Probe />
      </SelectedPersonProvider>,
    );
    signedInAs("user-1");
    rerender(
      <SelectedPersonProvider>
        <Probe />
      </SelectedPersonProvider>,
    );

    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(readLastSelectedPersonId()).toBe("person-1");
  });

  it("別の利用者に切り替わったら、前の利用者の選択を引き継がない", () => {
    signedInAs("user-1");
    const { rerender } = renderProbe();
    fireEvent.click(screen.getByText("選ぶ"));

    signedInAs("user-2");
    rerender(
      <SelectedPersonProvider>
        <Probe />
      </SelectedPersonProvider>,
    );

    expect(screen.getByTestId("selected")).toHaveTextContent("none");
  });

  it("ログインしていないときは、選んでも何も起きず、保存もしない", () => {
    mockUseAuth.mockReturnValue({ user: null });
    renderProbe();

    fireEvent.click(screen.getByText("選ぶ"));

    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(readLastSelectedPersonId()).toBeNull();
  });

  it("Providerの外で使うとエラーになる", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<Probe />)).toThrow(
      "useSelectedPerson hooks must be used within SelectedPersonProvider.",
    );
  });
});
