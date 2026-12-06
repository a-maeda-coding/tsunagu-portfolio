import type { ApiErrorResponse, ApiResult } from "@/types/api/common";

function getApiBaseUrl(): string {
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  if (!apiBaseUrl) {
    throw new Error("NEXT_PUBLIC_API_BASE_URL is not configured.");
  }

  return apiBaseUrl;
}

export class ApiError extends Error {
  status: number;
  code: string;
  requestId: string | null;
  retryAfter: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId: string | null,
    retryAfter: number | null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const error = (value as { error?: unknown }).error;

  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    message?: unknown;
  };

  return (
    typeof candidate.code === "string" && typeof candidate.message === "string"
  );
}

export type ApiFetchOptions = RequestInit & {
  token?: string;
};

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<ApiResult<T>> {
  const apiBaseUrl = getApiBaseUrl();

  const { token, headers, ...requestOptions } = options;

  const requestHeaders = new Headers(headers);

  if (!requestHeaders.has("Content-Type")) {
    requestHeaders.set("Content-Type", "application/json");
  }

  if (token) {
    requestHeaders.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;

  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...requestOptions,
      headers: requestHeaders,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "通信に失敗しました。", null, null);
  }

  const requestId = response.headers.get("X-Request-ID");

  const retryAfterHeader = response.headers.get("Retry-After");
  const parsedRetryAfter =
    retryAfterHeader !== null ? Number(retryAfterHeader) : null;
  const retryAfter =
    parsedRetryAfter !== null &&
    Number.isFinite(parsedRetryAfter) &&
    parsedRetryAfter >= 0
      ? parsedRetryAfter
      : null;

  if (!response.ok) {
    let body: unknown = null;

    try {
      body = await response.json();
    } catch {
      // JSONとして読めないエラー応答は共通エラーへ変換する
    }

    if (isApiErrorResponse(body)) {
      throw new ApiError(
        response.status,
        body.error.code,
        body.error.message,
        requestId,
        retryAfter,
      );
    }

    throw new ApiError(
      response.status,
      "UNKNOWN_API_ERROR",
      "APIリクエストに失敗しました。",
      requestId,
      retryAfter,
    );
  }

  if (response.status === 204) {
    return {
      data: undefined as T,
      requestId,
    };
  }

  const data = (await response.json()) as T;

  return {
    data,
    requestId,
  };
}
