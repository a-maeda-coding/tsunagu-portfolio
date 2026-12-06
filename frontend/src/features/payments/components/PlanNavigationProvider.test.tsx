import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  PlanNavigationProvider,
  usePlanNavigation,
} from "./PlanNavigationProvider";

const { mockUseAuth, pushMock } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

function wrapper({ children }: { children: ReactNode }) {
  return <PlanNavigationProvider>{children}</PlanNavigationProvider>;
}

beforeEach(() => {
  mockUseAuth.mockReset();
  pushMock.mockReset();
});

describe("PlanNavigationProvider", () => {
  it("購入前の入口を利用者ごとに一時保持してプラン画面を開き、明示的に破棄できる", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-a" } });
    const { result } = renderHook(() => usePlanNavigation(), { wrapper });

    act(() =>
      result.current.openPlan({ source: "menu", personId: "person-a" }),
    );
    expect(result.current.entry).toEqual({
      source: "menu",
      personId: "person-a",
    });
    expect(pushMock).toHaveBeenCalledWith("/plan");

    act(() => result.current.clearEntry());
    expect(result.current.entry).toBeNull();
  });

  it("ログアウトすると以前の入口を引き継がない", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-a" } });
    const { result, rerender } = renderHook(() => usePlanNavigation(), {
      wrapper,
    });
    act(() =>
      result.current.openPlan({
        source: "person-home",
        personId: "person-a",
      }),
    );

    mockUseAuth.mockReturnValue({ user: null });
    rerender();

    expect(result.current.entry).toBeNull();
  });

  it("別の利用者へ直接切り替わった場合も以前の入口を引き継がない", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-a" } });
    const { result, rerender } = renderHook(() => usePlanNavigation(), {
      wrapper,
    });
    act(() =>
      result.current.openPlan({ source: "menu", personId: "person-a" }),
    );

    mockUseAuth.mockReturnValue({ user: { uid: "user-b" } });
    rerender();

    expect(result.current.entry).toBeNull();
  });

  it("未ログイン時は入口を保持せずプラン画面も開かない", () => {
    mockUseAuth.mockReturnValue({ user: null });
    const { result } = renderHook(() => usePlanNavigation(), { wrapper });

    act(() =>
      result.current.openPlan({ source: "menu", personId: "person-a" }),
    );

    expect(result.current.entry).toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
