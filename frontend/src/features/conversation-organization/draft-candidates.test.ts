import { describe, expect, it } from "vitest";

import type { DraftCandidate } from "@/types/api/conversation-sessions";

import {
  CATEGORY_LABELS,
  canSaveDraft,
  createManualCandidate,
  findTextErrors,
  findUnresolvedCandidates,
  isBlankCandidate,
  isCancelableCandidate,
  parseDraftCandidates,
  validateCandidateText,
} from "./draft-candidates";

function candidate(overrides: Partial<DraftCandidate> = {}): DraftCandidate {
  return {
    draft_id: "550e8400-e29b-41d4-a716-446655440001",
    text: "架空の候補",
    category: "person_words",
    include_in_record: true,
    ...overrides,
  };
}

describe("CATEGORY_LABELS", () => {
  it("family_insightの利用者向け表示名は「あなたの気づき」", () => {
    expect(CATEGORY_LABELS).toEqual({
      person_words: "大切なことば",
      family_insight: "あなたの気づき",
      uncertain: "判断できない・曖昧",
    });
  });
});

describe("parseDraftCandidates", () => {
  it("正しい形式の候補一覧を返す", () => {
    const value = [
      candidate(),
      candidate({ draft_id: "id-2", category: "uncertain" }),
    ];

    expect(parseDraftCandidates(value)).toEqual(value);
  });

  it("候補0件の空配列も正常として返す", () => {
    expect(parseDraftCandidates([])).toEqual([]);
  });

  it("AI整理前のnullはnullを返す", () => {
    expect(parseDraftCandidates(null)).toBeNull();
  });

  it.each([
    [
      "draft_idなし",
      { text: "架空", category: "person_words", include_in_record: true },
    ],
    ["許可されない分類", { ...candidate(), category: "other" }],
    [
      "include_in_recordが真偽値でない",
      { ...candidate(), include_in_record: "true" },
    ],
    ["オブジェクトでない", "not-an-object"],
  ])("1件でも形式が不正なら一部だけ採用せずnullを返す(%s)", (_, invalid) => {
    expect(parseDraftCandidates([candidate(), invalid])).toBeNull();
  });

  it("配列でなければnullを返す", () => {
    expect(parseDraftCandidates({ draft_candidates: [] })).toBeNull();
  });

  it("想定外の項目は取り除く", () => {
    const [parsed] = parseDraftCandidates([
      { ...candidate(), source_type: "direct_quote" },
    ])!;

    expect(Object.keys(parsed).sort()).toEqual([
      "category",
      "draft_id",
      "include_in_record",
      "text",
    ]);
  });
});

describe("createManualCandidate", () => {
  it("uncertain・保存しない・空のtextで始まり、UUIDのdraft_idを持つ", () => {
    const manual = createManualCandidate();

    expect(manual).toMatchObject({
      text: "",
      category: "uncertain",
      include_in_record: false,
    });
    expect(manual.draft_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it("追加ごとに異なるdraft_idを生成する", () => {
    expect(createManualCandidate().draft_id).not.toBe(
      createManualCandidate().draft_id,
    );
  });
});

describe("validateCandidateText", () => {
  it.each(["", "   ", "\n"])("空文字・空白のみはエラー: %j", (text) => {
    expect(validateCandidateText(text)).toBe("内容を入力してください。");
  });

  it("301文字以上はエラー", () => {
    expect(validateCandidateText("あ".repeat(301))).toBe(
      "300文字以内で入力してください。",
    );
  });

  it("300文字までは正常", () => {
    expect(validateCandidateText("あ".repeat(300))).toBeNull();
  });
});

describe("findTextErrors / canSaveDraft", () => {
  it("保存しない候補もtextを検証する", () => {
    const candidates = [
      candidate({ draft_id: "ok" }),
      candidate({ draft_id: "empty", text: "", include_in_record: false }),
    ];

    expect(findTextErrors(candidates)).toEqual({
      empty: "内容を入力してください。",
    });
    expect(canSaveDraft(candidates)).toBe(false);
  });

  it("すべて正常なら保存できる(0件も保存できる)", () => {
    expect(canSaveDraft([candidate()])).toBe(true);
    expect(canSaveDraft([])).toBe(true);
  });
});

describe("findUnresolvedCandidates", () => {
  it("uncertainのまま保存対象の候補だけを返す", () => {
    const candidates = [
      candidate({
        draft_id: "a",
        category: "uncertain",
        include_in_record: true,
      }),
      candidate({
        draft_id: "b",
        category: "uncertain",
        include_in_record: false,
      }),
      candidate({ draft_id: "c", category: "family_insight" }),
    ];

    expect(findUnresolvedCandidates(candidates)).toEqual(["a"]);
  });
});

describe("isBlankCandidate", () => {
  it("空文字・空白のみの候補を空欄とする", () => {
    expect(isBlankCandidate(candidate({ text: "" }))).toBe(true);
    expect(isBlankCandidate(candidate({ text: " 　\n" }))).toBe(true);
    expect(isBlankCandidate(candidate({ text: "架空の候補" }))).toBe(false);
  });
});

describe("isCancelableCandidate", () => {
  it("保存へ送っていない空欄の候補だけを取り消せる", () => {
    const submitted = new Set(["submitted"]);

    expect(
      isCancelableCandidate(
        candidate({ draft_id: "new", text: "" }),
        submitted,
      ),
    ).toBe(true);
    expect(
      isCancelableCandidate(
        candidate({ draft_id: "new", text: "架空の入力" }),
        submitted,
      ),
    ).toBe(false);
    expect(
      isCancelableCandidate(
        candidate({ draft_id: "submitted", text: "" }),
        submitted,
      ),
    ).toBe(false);
  });
});
