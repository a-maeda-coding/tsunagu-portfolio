import { describe, expect, it } from "vitest";

import { buildEntryPath, parseEntryReturnPath } from "./entry-return";

describe("buildEntryPath", () => {
  it("記録一覧への戻り先つきの入口のパスを作る", () => {
    expect(buildEntryPath("/records")).toBe("/persons?next=%2Frecords");
  });

  it("許可していない戻り先は付けない", () => {
    expect(buildEntryPath("/home")).toBe("/persons");
    expect(buildEntryPath("https://example.com")).toBe("/persons");
  });
});

describe("parseEntryReturnPath", () => {
  it("許可した戻り先を取り出す", () => {
    expect(parseEntryReturnPath("?next=%2Frecords")).toBe("/records");
    expect(parseEntryReturnPath("?next=/records")).toBe("/records");
  });

  it("作ったパスの戻り先を、そのまま取り出せる", () => {
    const path = buildEntryPath("/records");
    const search = path.slice(path.indexOf("?"));

    expect(parseEntryReturnPath(search)).toBe("/records");
  });

  it("戻り先がなければnullを返す", () => {
    expect(parseEntryReturnPath("")).toBeNull();
    expect(parseEntryReturnPath("?other=1")).toBeNull();
  });

  it("許可していない戻り先(外部URL・別のパス)は無視してnullを返す", () => {
    expect(parseEntryReturnPath("?next=https%3A%2F%2Fexample.com")).toBeNull();
    expect(parseEntryReturnPath("?next=%2F%2Fexample.com")).toBeNull();
    expect(parseEntryReturnPath("?next=%2Fhome")).toBeNull();
    expect(parseEntryReturnPath("?next=%2Frecords%2Fabc")).toBeNull();
  });
});
