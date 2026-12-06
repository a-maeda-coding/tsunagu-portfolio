import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";
import type { DraftCandidate } from "@/types/api/conversation-sessions";

import { saveConversationDraft } from "./api";

const DRAFT_CANDIDATES: DraftCandidate[] = [
  {
    draft_id: "550e8400-e29b-41d4-a716-446655440001",
    text: "架空の候補",
    category: "uncertain",
    include_in_record: true,
  },
];

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8000/api/v1");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("saveConversationDraft", () => {
  it("draft_candidatesをToken付きのPATCHで送る", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          draft_candidates: DRAFT_CANDIDATES,
          current_stage: "review",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await saveConversationDraft(
      "test-token",
      "s1",
      DRAFT_CANDIDATES,
    );

    expect(result).toEqual({
      draft_candidates: DRAFT_CANDIDATES,
      current_stage: "review",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8000/api/v1/conversation-sessions/s1/draft",
    );
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({
      draft_candidates: DRAFT_CANDIDATES,
    });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("保存できない場合はApiErrorを呼び出し元へ返す", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "INVALID_STAGE",
              message: "現在の段階では整理候補を保存できません。",
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const error = await saveConversationDraft("test-token", "s1", []).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "INVALID_STAGE" });
  });
});
