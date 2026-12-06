import { describe, expect, it } from "vitest";

import { validateDisplayName } from "./profile-validation";
import { isPersonRelationship } from "./relationship";

describe("validateDisplayName", () => {
  it("1文字以上30文字以内ならエラーなし", () => {
    expect(validateDisplayName("花")).toBeNull();
    expect(validateDisplayName("あ".repeat(30))).toBeNull();
  });

  it("空・空白のみは入力を促す", () => {
    expect(validateDisplayName("")).toBe("この方の呼び名を入力してください。");
    expect(validateDisplayName("   ")).toBe(
      "この方の呼び名を入力してください。",
    );
    expect(validateDisplayName("　\t")).toBe(
      "この方の呼び名を入力してください。",
    );
  });

  it("前後の空白を除いて数える(空白を足して30文字を超えても通る)", () => {
    expect(validateDisplayName(`  ${"あ".repeat(30)}  `)).toBeNull();
  });

  it("31文字以上はエラー", () => {
    expect(validateDisplayName("あ".repeat(31))).toBe(
      "この方の呼び名は30文字以内で入力してください。",
    );
  });

  it("絵文字などは1文字として数える(Backendと同じ)", () => {
    expect(validateDisplayName("😀".repeat(30))).toBeNull();
    expect(validateDisplayName("😀".repeat(31))).not.toBeNull();
  });
});

describe("isPersonRelationship", () => {
  it("4つの値だけを許可する", () => {
    expect(isPersonRelationship("mother")).toBe(true);
    expect(isPersonRelationship("father")).toBe(true);
    expect(isPersonRelationship("spouse")).toBe(true);
    expect(isPersonRelationship("other")).toBe(true);
    expect(isPersonRelationship("")).toBe(false);
    expect(isPersonRelationship("friend")).toBe(false);
  });
});
