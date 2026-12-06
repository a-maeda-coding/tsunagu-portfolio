import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readLastSelectedPersonId,
  saveLastSelectedPersonId,
} from "./last-selected-person";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("last-selected-person", () => {
  it("保存したIDを読み出せる", () => {
    saveLastSelectedPersonId("person-1");

    expect(readLastSelectedPersonId()).toBe("person-1");
  });

  it("何も保存していなければnullを返す", () => {
    expect(readLastSelectedPersonId()).toBeNull();
  });

  it("あとから保存したIDで上書きされる", () => {
    saveLastSelectedPersonId("person-1");
    saveLastSelectedPersonId("person-2");

    expect(readLastSelectedPersonId()).toBe("person-2");
  });

  it("ブラウザが読み出しを許可しない場合はnullを返す", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(readLastSelectedPersonId()).toBeNull();
  });

  it("ブラウザが保存を許可しない場合でも例外を投げない", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(() => saveLastSelectedPersonId("person-1")).not.toThrow();
  });
});
