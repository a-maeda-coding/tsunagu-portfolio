import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch } from "./api-client";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8000/api/v1");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("apiFetch", () => {
  it("returns response data and request id on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: "test-id" }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-Request-ID": "request-123",
          },
        }),
      ),
    );

    const result = await apiFetch<{ id: string }>("/test");

    expect(result).toEqual({
      data: { id: "test-id" },
      requestId: "request-123",
    });
  });

  it("handles 204 no content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 204,
          headers: {
            "X-Request-ID": "request-204",
          },
        }),
      ),
    );

    const result = await apiFetch<void>("/test");

    expect(result).toEqual({
      data: undefined,
      requestId: "request-204",
    });
  });

  it("adds bearer token when token is provided", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      }),
    );

    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/test", {
      token: "test-token",
    });

    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);

    expect(headers.get("Authorization")).toBe("Bearer test-token");
  });

  it("throws ApiError for backend error response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "AUTHENTICATION_REQUIRED",
              message: "認証が必要です。",
            },
          }),
          {
            status: 401,
            headers: {
              "Content-Type": "application/json",
              "X-Request-ID": "request-401",
            },
          },
        ),
      ),
    );

    try {
      await apiFetch("/test");
      throw new Error("Expected apiFetch to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);

      const apiError = error as ApiError;

      expect(apiError.status).toBe(401);
      expect(apiError.code).toBe("AUTHENTICATION_REQUIRED");
      expect(apiError.message).toBe("認証が必要です。");
      expect(apiError.requestId).toBe("request-401");
      expect(apiError.retryAfter).toBeNull();
    }
  });

  it("reads Retry-After header for 429 response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "RATE_LIMIT_EXCEEDED",
              message: "リクエスト回数の上限に達しました。",
            },
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "X-Request-ID": "request-429",
              "Retry-After": "30",
            },
          },
        ),
      ),
    );

    try {
      await apiFetch("/test");
      throw new Error("Expected apiFetch to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);

      const apiError = error as ApiError;

      expect(apiError.status).toBe(429);
      expect(apiError.code).toBe("RATE_LIMIT_EXCEEDED");
      expect(apiError.message).toBe("リクエスト回数の上限に達しました。");
      expect(apiError.requestId).toBe("request-429");
      expect(apiError.retryAfter).toBe(30);
    }
  });

  it("throws NETWORK_ERROR when fetch fails", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network failed"));

    vi.stubGlobal("fetch", fetchMock);

    try {
      await apiFetch("/test");
      throw new Error("Expected apiFetch to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);

      const apiError = error as ApiError;

      expect(apiError.status).toBe(0);
      expect(apiError.code).toBe("NETWORK_ERROR");
      expect(apiError.message).toBe("通信に失敗しました。");
      expect(apiError.requestId).toBeNull();
      expect(apiError.retryAfter).toBeNull();
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
