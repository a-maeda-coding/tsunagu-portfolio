import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";

import { getAcpThemeItems, getAcpThemes, getPastWords } from "./api";

const TOKEN = "dummy-token-for-test";
const PERSON_ID = "550e8400-e29b-41d4-a716-446655440000";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function requestOf(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, headers: new Headers(init.headers) };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8000/api/v1");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("getAcpThemes", () => {
  it("GET /acp-themes をTokenつきで呼び、テーマ一覧を返す", async () => {
    const body = {
      themes: [
        {
          id: 1,
          code: "theme_1",
          name: "大切にしていること・自分らしさ",
          sort_order: 1,
        },
      ],
    };
    const fetchMock = mockFetch(jsonResponse(body));

    const result = await getAcpThemes(TOKEN);

    const { url, headers } = requestOf(fetchMock);
    expect(url).toBe("http://localhost:8000/api/v1/acp-themes");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(result).toEqual(body);
  });
});

describe("getAcpThemeItems", () => {
  it("GET /acp-themes/{theme_id}/items を呼び、テーマと項目を返す", async () => {
    const body = {
      theme: {
        id: 5,
        code: "theme_5",
        name: "重い病気になったときに大切にしたいこと",
      },
      items: [
        {
          id: 16,
          code: "theme_5_step_1",
          name: "「もしものとき」について考えた経験",
          item_type: "step",
          sort_order: 1,
        },
      ],
    };
    const fetchMock = mockFetch(jsonResponse(body));

    const result = await getAcpThemeItems(5, TOKEN);

    const { url, headers } = requestOf(fetchMock);
    expect(url).toBe("http://localhost:8000/api/v1/acp-themes/5/items");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(result).toEqual(body);
  });

  it("テーマが存在しない場合は404のApiErrorを送出する", async () => {
    mockFetch(
      jsonResponse(
        {
          error: {
            code: "NOT_FOUND",
            message: "対象のリソースが見つかりません。",
          },
        },
        404,
      ),
    );

    const promise = getAcpThemeItems(999, TOKEN);

    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });
});

describe("getPastWords", () => {
  it("GET /persons/{person_id}/past-words?theme_id= を呼び、候補を返す", async () => {
    const body = {
      past_words: [
        {
          id: "acp-record-id",
          text: "架空の大切なことば",
          recorded_at: "2026-09-17T10:00:00+09:00",
        },
      ],
    };
    const fetchMock = mockFetch(jsonResponse(body));

    const result = await getPastWords(PERSON_ID, 4, TOKEN);

    const { url, headers } = requestOf(fetchMock);
    expect(url).toBe(
      `http://localhost:8000/api/v1/persons/${PERSON_ID}/past-words?theme_id=4`,
    );
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(result).toEqual(body);
  });

  it("候補が0件の場合は空配列を返す", async () => {
    mockFetch(jsonResponse({ past_words: [] }));

    const result = await getPastWords(PERSON_ID, 4, TOKEN);

    expect(result.past_words).toEqual([]);
  });

  it("本人IDをURLとして安全な形にエンコードする", async () => {
    const fetchMock = mockFetch(jsonResponse({ past_words: [] }));

    await getPastWords("a/b?c", 1, TOKEN);

    const { url } = requestOf(fetchMock);
    expect(url).toBe(
      "http://localhost:8000/api/v1/persons/a%2Fb%3Fc/past-words?theme_id=1",
    );
  });

  it("他ユーザーの本人の場合は403のApiErrorを送出する", async () => {
    mockFetch(
      jsonResponse(
        {
          error: {
            code: "ACCESS_DENIED",
            message: "このリソースへアクセスする権限がありません。",
          },
        },
        403,
      ),
    );

    await expect(getPastWords(PERSON_ID, 4, TOKEN)).rejects.toMatchObject({
      status: 403,
      code: "ACCESS_DENIED",
    });
  });
});
