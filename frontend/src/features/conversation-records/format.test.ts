import { describe, expect, it } from "vitest";

import { formatRecordedAt } from "./format";
import { recordDetailPath, RECORDS_PATH } from "./paths";

describe("formatRecordedAt", () => {
  it("日本時間の「年月日 時:分」にする", () => {
    expect(formatRecordedAt("2026-09-20T10:00:00+09:00")).toBe(
      "2026年9月20日 10:00",
    );
  });

  it("UTCの日時も、日本時間に直して表示する", () => {
    // 2026-09-20 01:30 UTC = 日本時間 10:30
    expect(formatRecordedAt("2026-09-20T01:30:00Z")).toBe(
      "2026年9月20日 10:30",
    );
  });

  it("日付をまたぐ場合も、日本時間の日付で表示する", () => {
    // 2026-09-20 16:00 UTC = 日本時間 9/21 01:00
    expect(formatRecordedAt("2026-09-20T16:00:00Z")).toBe(
      "2026年9月21日 01:00",
    );
  });

  it("解釈できない値は、そのまま返す", () => {
    expect(formatRecordedAt("not-a-date")).toBe("not-a-date");
  });
});

describe("記録のURL", () => {
  it("一覧は /records", () => {
    expect(RECORDS_PATH).toBe("/records");
  });

  it("詳細は /records/{記録ID}。特殊文字はエンコードする", () => {
    expect(recordDetailPath("abc")).toBe("/records/abc");
    expect(recordDetailPath("a/b")).toBe("/records/a%2Fb");
  });
});
