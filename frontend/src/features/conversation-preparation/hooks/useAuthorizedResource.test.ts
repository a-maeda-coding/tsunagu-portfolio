import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthorizedResource } from "./useAuthorizedResource";

const TOKEN = "dummy-token-for-test";

const authMock = vi.hoisted(() => ({
  status: "signedIn" as "loading" | "signedOut" | "signedIn",
  getIdToken: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => authMock,
}));

beforeEach(() => {
  authMock.status = "signedIn";
  authMock.getIdToken.mockReset().mockResolvedValue(TOKEN);
});

describe("useAuthorizedResource", () => {
  it("Tokenを取得してから読み込み、結果を返す", async () => {
    const load = vi.fn().mockResolvedValue(["結果"]);

    const { result } = renderHook(() => useAuthorizedResource(load));

    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toEqual(["結果"]);
    expect(load).toHaveBeenCalledWith(TOKEN);
  });

  it("読み込みに失敗したらerrorになり、retryで再読み込みできる", async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("failed"))
      .mockResolvedValueOnce(["再取得"]);

    const { result } = renderHook(() => useAuthorizedResource(load));

    await waitFor(() => expect(result.current.status).toBe("error"));

    act(() => result.current.retry());

    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toEqual(["再取得"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("Tokenの取得に失敗した場合もerrorになる", async () => {
    authMock.getIdToken.mockRejectedValue(new Error("token failed"));
    const load = vi.fn();

    const { result } = renderHook(() => useAuthorizedResource(load));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(load).not.toHaveBeenCalled();
  });

  it("認証状態の確認中は読み込まない", () => {
    authMock.status = "loading";
    const load = vi.fn();

    const { result } = renderHook(() => useAuthorizedResource(load));

    expect(result.current.status).toBe("loading");
    expect(load).not.toHaveBeenCalled();
  });

  it("未ログインでは読み込まず、errorを返す", () => {
    authMock.status = "signedOut";
    const load = vi.fn();

    const { result } = renderHook(() => useAuthorizedResource(load));

    expect(result.current.status).toBe("error");
    expect(load).not.toHaveBeenCalled();
  });

  it("loadがnullなら読み込まない", () => {
    const { result } = renderHook(() => useAuthorizedResource(null));

    expect(result.current.status).toBe("loading");
    expect(authMock.getIdToken).not.toHaveBeenCalled();
  });

  it("loadが変わった場合は、以前の応答を使わない", async () => {
    let resolveFirst: (value: string[]) => void = () => {};
    const first = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const second = vi.fn().mockResolvedValue(["新しいテーマ"]);

    const { result, rerender } = renderHook(
      ({ load }) => useAuthorizedResource(load),
      { initialProps: { load: first as (token: string) => Promise<string[]> } },
    );
    await waitFor(() => expect(first).toHaveBeenCalled());

    rerender({ load: second });
    await waitFor(() => expect(result.current.status).toBe("ready"));

    // 古い応答が後から届いても、表示は新しい結果のまま
    await act(async () => resolveFirst(["古いテーマ"]));

    expect(result.current.data).toEqual(["新しいテーマ"]);
  });
});
