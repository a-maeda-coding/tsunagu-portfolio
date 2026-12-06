import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";

import {
  completeConversationSession,
  createConversationSession,
  discardConversationSession,
  fetchConversationSession,
  fetchConversationSessionSummary,
  saveConversationReflection,
  updateConversationSessionStage,
} from "./api";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8000/api/v1");
});

describe("discardConversationSession", () => {
  it("確認済みsessionの削除をToken付きで送り、204を成功として扱う", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      discardConversationSession("test-token", "s1"),
    ).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/api/v1/conversation-sessions/s1");
    expect(init.method).toBe("DELETE");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("削除できない場合は失敗を呼び出し元へ返す", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { code: "NOT_FOUND", message: "なし" } }, 404),
        ),
    );

    await expect(
      discardConversationSession("test-token", "s1"),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("fetchConversationSession", () => {
  it("途中会話があれば、Tokenを付けて取得してsessionを返す", async () => {
    const session = {
      id: "s1",
      person_id: "a",
      selected_item_id: 1,
      opening_phrase: "こんにちは",
      follow_up_phrases: [],
      conversation_note: null,
      draft_candidates: null,
      current_stage: "proposal",
      created_at: "2026-10-01T10:00:00+09:00",
      updated_at: "2026-10-01T10:00:00+09:00",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ session }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchConversationSession("test-token", "a");

    expect(result).toEqual(session);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/persons/a/conversation-session",
    );
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("途中会話がなければ、エラーではなくnullを返す", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ session: null })),
    );

    expect(await fetchConversationSession("test-token", "a")).toBeNull();
  });

  it("失敗したらApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: "ACCESS_DENIED", message: "拒否" } },
            403,
          ),
        ),
    );

    await expect(
      fetchConversationSession("test-token", "a"),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("fetchConversationSessionSummary", () => {
  it("本文を含まない途中会話概要をsummary指定とToken付きで取得する", async () => {
    const summary = {
      has_session: true,
      session_id: "s1",
      current_stage: "reflection",
      updated_at: "2026-10-01T10:00:00+09:00",
      recording_access: "family_plan_required",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(summary));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchConversationSessionSummary("test-token", "a"),
    ).resolves.toEqual(summary);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/persons/a/conversation-session?view=summary",
    );
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });
});

describe("createConversationSession", () => {
  it("POSTでTokenとRequestを送り、作成したsessionを返す", async () => {
    const response = {
      id: "s1",
      person_id: "a",
      selected_item_id: 1,
      opening_phrase: "こんにちは",
      follow_up_phrases: [],
      current_stage: "proposal",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(response, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createConversationSession("test-token", "a", {
      selected_item_id: 1,
      trigger: "きっかけ",
      selected_past_record_id: null,
    });

    expect(result).toEqual(response);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/persons/a/conversation-sessions",
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      selected_item_id: 1,
      trigger: "きっかけ",
      selected_past_record_id: null,
    });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("失敗したらApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: "AI_PROPOSAL_FAILED", message: "失敗" } },
            502,
          ),
        ),
    );

    await expect(
      createConversationSession("test-token", "a", {
        selected_item_id: 1,
        trigger: null,
        selected_past_record_id: null,
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("updateConversationSessionStage", () => {
  it("PATCHでTokenとcurrent_stageを送り、更新結果を返す", async () => {
    const response = {
      id: "s1",
      current_stage: "reflection",
      updated_at: "2026-10-03T10:00:00+09:00",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(response));
    vi.stubGlobal("fetch", fetchMock);

    const result = await updateConversationSessionStage(
      "test-token",
      "s1",
      "reflection",
    );

    expect(result).toEqual(response);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/conversation-sessions/s1/stage",
    );
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({
      current_stage: "reflection",
    });
  });

  it("失敗したらApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: "INVALID_STAGE_TRANSITION", message: "失敗" } },
            409,
          ),
        ),
    );

    await expect(
      updateConversationSessionStage("test-token", "s1", "reflection"),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("completeConversationSession", () => {
  const response = {
    record_id: "r1",
    created_at: "2026-10-11T10:00:00+09:00",
  };

  it("正式保存をTokenつきでPOSTし、Request Bodyは送らず、記録のIDを返す", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(response, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await completeConversationSession("test-token", "s1");

    expect(result).toEqual(response);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/conversation-sessions/s1/complete",
    );
    expect(init.method).toBe("POST");
    // 保存する内容はBackendがsessionから取得する
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("保存済みの再送(200)も、新規保存(201)と同じ形で成功として扱う", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(response, 200)),
    );

    expect(await completeConversationSession("test-token", "s1")).toEqual(
      response,
    );
  });

  it("sessionのIDは、URLの一部として安全に組み立てる", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(response, 201));
    vi.stubGlobal("fetch", fetchMock);

    await completeConversationSession("test-token", "a/b");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:8000/api/v1/conversation-sessions/a%2Fb/complete",
    );
  });

  it.each([
    [409, "RECORD_INVALIDATED"],
    [409, "INVALID_STAGE"],
    [422, "VALIDATION_ERROR"],
    [404, "NOT_FOUND"],
    [403, "ACCESS_DENIED"],
    [500, "INTERNAL_SERVER_ERROR"],
  ])(
    "%sの%sは、成功扱いにせず、ApiErrorのstatus・codeのまま呼び出し元へ返す",
    async (status, code) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse({ error: { code, message: "失敗" } }, status),
          ),
      );

      const result = completeConversationSession("test-token", "s1");

      await expect(result).rejects.toBeInstanceOf(ApiError);
      await expect(result).rejects.toMatchObject({ status, code });
    },
  );
});

describe("saveConversationReflection", () => {
  it("原文をPATCHし、空欄も省略せず送る", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        id: "s1",
        conversation_note: null,
        current_stage: "reflection",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await saveConversationReflection("test-token", "s1", "");

    expect(result.current_stage).toBe("reflection");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/conversation-sessions/s1/reflection",
    );
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ conversation_note: "" });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });
});
