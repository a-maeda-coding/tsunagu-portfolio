import { describe, expect, it } from "vitest";

import { formatPlanExpiry } from "./format";

describe("formatPlanExpiry", () => {
  it("UTC日時を日本時間の日付・時刻で表示する", () => {
    expect(formatPlanExpiry("2027-10-08T09:30:00Z")).toBe(
      "2027年10月8日 18:30",
    );
  });

  it("不正な日時は推測せず確認不能とする", () => {
    expect(formatPlanExpiry("invalid")).toBe("確認できません");
  });
});
