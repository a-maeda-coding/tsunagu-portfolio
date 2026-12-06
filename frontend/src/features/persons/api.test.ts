import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-client";

import { createPerson, fetchPerson, fetchPersons, updatePerson } from "./api";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8000/api/v1");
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

function errorResponse(status: number, code: string) {
  return jsonResponse({ error: { code, message: "エラー" } }, status);
}

describe("fetchPersons", () => {
  it("GET /personsをTokenを付けて呼び、本人の配列を返す", async () => {
    const persons = [{ id: "a", display_name: "花子", relationship: "mother" }];
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ persons }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchPersons("test-token");

    expect(result).toEqual(persons);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/api/v1/persons");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("本人が0名なら空配列を返す", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ persons: [] })),
    );

    expect(await fetchPersons("test-token")).toEqual([]);
  });

  it("失敗したらApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorResponse(401, "AUTHENTICATION_REQUIRED")),
    );

    await expect(fetchPersons("test-token")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("fetchPerson", () => {
  it("GET /persons/{person_id}をTokenを付けて呼び、本人の詳細を返す", async () => {
    const person = {
      id: "a",
      display_name: "花子",
      relationship: "mother",
      created_at: "2026-10-01T10:00:00+09:00",
      updated_at: "2026-10-01T10:00:00+09:00",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(person));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchPerson("test-token", "a");

    expect(result).toEqual(person);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/api/v1/persons/a");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("本人が見つからなければApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorResponse(404, "NOT_FOUND")),
    );

    await expect(fetchPerson("test-token", "a")).rejects.toBeInstanceOf(
      ApiError,
    );
  });
});

describe("createPerson", () => {
  it("POST /personsをTokenと本文を付けて呼び、登録した本人を返す", async () => {
    const created = {
      id: "a",
      display_name: "花子",
      relationship: "mother",
      created_at: "2026-10-03T10:00:00+09:00",
      updated_at: "2026-10-03T10:00:00+09:00",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(created, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createPerson("test-token", {
      display_name: "花子",
      relationship: "mother",
    });

    expect(result).toEqual(created);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/api/v1/persons");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      display_name: "花子",
      relationship: "mother",
    });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("上限に達していたら、コードを保ったApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorResponse(409, "PERSON_LIMIT_REACHED")),
    );

    await expect(
      createPerson("test-token", {
        display_name: "花子",
        relationship: "mother",
      }),
    ).rejects.toMatchObject({ status: 409, code: "PERSON_LIMIT_REACHED" });
  });
});

describe("updatePerson", () => {
  it("PATCH /persons/{person_id}をTokenと本文を付けて呼び、更新後の本人を返す", async () => {
    const updated = {
      id: "a",
      display_name: "花子さん",
      relationship: "spouse",
      created_at: "2026-10-03T10:00:00+09:00",
      updated_at: "2026-10-04T10:00:00+09:00",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(updated));
    vi.stubGlobal("fetch", fetchMock);

    const result = await updatePerson("test-token", "a", {
      display_name: "花子さん",
      relationship: "spouse",
    });

    expect(result).toEqual(updated);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/api/v1/persons/a");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({
      display_name: "花子さん",
      relationship: "spouse",
    });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });

  it("入力不正(422)なら、コードを保ったApiErrorを投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorResponse(422, "VALIDATION_ERROR")),
    );

    await expect(
      updatePerson("test-token", "a", { display_name: "" }),
    ).rejects.toMatchObject({ status: 422, code: "VALIDATION_ERROR" });
  });
});
