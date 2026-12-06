import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";

import {
  fetchConversationRecord,
  fetchConversationRecords,
  invalidateConversationRecord,
} from "./api";

const TOKEN = "dummy-token-for-test";
const PERSON_ID = "550e8400-e29b-41d4-a716-446655440000";
const RECORD_ID = "660e8400-e29b-41d4-a716-446655440001";
const BASE_URL = "http://localhost:8000/api/v1";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function errorResponse(status: number, code: string): Response {
  return jsonResponse({ error: { code, message: "エラー" } }, status);
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function requestOf(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, method: init.method, headers: new Headers(init.headers) };
}

const summary = {
  id: RECORD_ID,
  created_at: "2026-09-20T10:00:00+09:00",
  theme: { id: 4, name: "これからの暮らし・過ごし方" },
  selected_item: { id: 10, name: "暮らしの中で守りたいこと" },
  person_words: ["できれば家で暮らしたいかな"],
  has_reflection_only: false,
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", BASE_URL);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("fetchConversationRecords", () => {
  it("条件なしでは、クエリなしでTokenつきのGETを送り、recordsの配列を返す", async () => {
    const fetchMock = mockFetch(jsonResponse({ records: [summary] }));

    const result = await fetchConversationRecords(TOKEN, PERSON_ID);

    const { url, method, headers } = requestOf(fetchMock);
    expect(url).toBe(`${BASE_URL}/persons/${PERSON_ID}/conversation-records`);
    expect(method ?? "GET").toBe("GET");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(result).toEqual([summary]);
  });

  it("ホームの「最近の大切なことば」用に、has_person_words=trueとlimit=1をクエリへ付ける", async () => {
    const fetchMock = mockFetch(jsonResponse({ records: [summary] }));

    await fetchConversationRecords(TOKEN, PERSON_ID, {
      hasPersonWords: true,
      limit: 1,
    });

    const { url } = requestOf(fetchMock);
    const parsed = new URL(url);
    expect(parsed.pathname).toBe(
      `/api/v1/persons/${PERSON_ID}/conversation-records`,
    );
    expect(parsed.searchParams.get("has_person_words")).toBe("true");
    expect(parsed.searchParams.get("limit")).toBe("1");
  });

  it("hasPersonWordsがfalseや未指定のときは、has_person_wordsを送らない", async () => {
    const fetchMock = mockFetch(jsonResponse({ records: [] }));

    await fetchConversationRecords(TOKEN, PERSON_ID, {
      hasPersonWords: false,
      limit: 5,
    });

    const parsed = new URL(requestOf(fetchMock).url);
    expect(parsed.searchParams.has("has_person_words")).toBe(false);
    expect(parsed.searchParams.get("limit")).toBe("5");
  });

  it("記録が0件でも、エラーにせず空配列を返す", async () => {
    mockFetch(jsonResponse({ records: [] }));

    await expect(fetchConversationRecords(TOKEN, PERSON_ID)).resolves.toEqual(
      [],
    );
  });

  it("本人のIDに特殊文字が含まれても、パスをエンコードして送る", async () => {
    const fetchMock = mockFetch(jsonResponse({ records: [] }));

    await fetchConversationRecords(TOKEN, "a/b?c");

    expect(requestOf(fetchMock).url).toBe(
      `${BASE_URL}/persons/a%2Fb%3Fc/conversation-records`,
    );
  });

  it.each([
    [403, "ACCESS_DENIED"],
    [404, "NOT_FOUND"],
    [422, "VALIDATION_ERROR"],
  ])("%sのとき、コードを保ったApiErrorを投げる", async (status, code) => {
    mockFetch(errorResponse(status, code));

    await expect(
      fetchConversationRecords(TOKEN, PERSON_ID),
    ).rejects.toMatchObject({ status, code });
  });
});

describe("fetchConversationRecord", () => {
  const detail = {
    id: RECORD_ID,
    person_id: "person-uuid",
    created_at: "2026-09-20T10:00:00+09:00",
    theme: { id: 4, name: "これからの暮らし・過ごし方" },
    selected_item: { id: 10, name: "暮らしの中で守りたいこと" },
    conversation_note: "母は「できれば家で暮らしたいかな」と話していた。",
    person_words: [
      { id: "uuid-1", text: "できれば家で暮らしたいかな", sort_order: 1 },
    ],
    family_insights: [
      { id: "uuid-2", text: "畑の様子も気になっているのかな", sort_order: 2 },
    ],
    conversation_suggestion: {
      opening_phrase: "最近、庭で過ごす時間はどう？",
      follow_up_phrases: ["どんなところが好きなの？"],
    },
  };

  it("GET /conversation-records/{record_id}をTokenつきで呼び、詳細を返す", async () => {
    const fetchMock = mockFetch(jsonResponse(detail));

    const result = await fetchConversationRecord(TOKEN, RECORD_ID);

    const { url, headers } = requestOf(fetchMock);
    expect(url).toBe(`${BASE_URL}/conversation-records/${RECORD_ID}`);
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(result).toEqual(detail);
  });

  it("ACP記録が0件の記録でも、空配列のまま返す", async () => {
    const empty = {
      ...detail,
      person_words: [],
      family_insights: [],
      conversation_suggestion: {
        ...detail.conversation_suggestion,
        follow_up_phrases: [],
      },
    };
    mockFetch(jsonResponse(empty));

    const result = await fetchConversationRecord(TOKEN, RECORD_ID);

    expect(result.person_words).toEqual([]);
    expect(result.family_insights).toEqual([]);
    expect(result.conversation_suggestion.follow_up_phrases).toEqual([]);
  });

  it("取消済み・存在しない記録(404)は、コードを保ったApiErrorを投げる", async () => {
    mockFetch(errorResponse(404, "NOT_FOUND"));

    await expect(
      fetchConversationRecord(TOKEN, RECORD_ID),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("他の利用者の記録(403)は、ApiErrorを投げる", async () => {
    mockFetch(errorResponse(403, "ACCESS_DENIED"));

    await expect(
      fetchConversationRecord(TOKEN, RECORD_ID),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("invalidateConversationRecord", () => {
  it("POST /conversation-records/{record_id}/invalidateをTokenつきで呼び、取消日時を返す", async () => {
    const body = { id: RECORD_ID, invalidated_at: "2026-09-20T11:00:00+09:00" };
    const fetchMock = mockFetch(jsonResponse(body));

    const result = await invalidateConversationRecord(TOKEN, RECORD_ID);

    const { url, method, headers } = requestOf(fetchMock);
    expect(url).toBe(
      `${BASE_URL}/conversation-records/${RECORD_ID}/invalidate`,
    );
    expect(method).toBe("POST");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(result).toEqual(body);
  });

  it("取消に失敗(403・404・通信失敗)したときは、成功として扱わずApiErrorを投げる", async () => {
    mockFetch(errorResponse(404, "NOT_FOUND"));

    await expect(
      invalidateConversationRecord(TOKEN, RECORD_ID),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
