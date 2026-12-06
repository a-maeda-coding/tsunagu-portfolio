import { describe, expect, it } from "vitest";

import { parseConfirmationCandidates } from "./confirmation-candidates";

const person = {
  draft_id: "d1",
  text: "できれば家で暮らしたいかな",
  category: "person_words",
  include_in_record: true,
};
const insight = {
  draft_id: "d2",
  text: "畑も気になっているのかな",
  category: "family_insight",
  include_in_record: true,
};

describe("parseConfirmationCandidates", () => {
  it("形が正しい候補は、順番もそのまま返す", () => {
    expect(parseConfirmationCandidates([person, insight])).toEqual([
      person,
      insight,
    ]);
  });

  it("候補0件([])は、正常な状態として空配列を返す", () => {
    expect(parseConfirmationCandidates([])).toEqual([]);
  });

  it("未生成(null)は、保存の判断材料にならないためnullを返す", () => {
    expect(parseConfirmationCandidates(null)).toBeNull();
  });

  it("保存対象にしない候補なら、分類が未確定(uncertain)でも許可する", () => {
    const unsure = {
      ...person,
      category: "uncertain",
      include_in_record: false,
    };

    expect(parseConfirmationCandidates([person, unsure])).toEqual([
      person,
      unsure,
    ]);
  });

  it("保存対象に、分類が未確定(uncertain)の候補が残っていたら、nullを返す", () => {
    const unsure = {
      ...person,
      category: "uncertain",
      include_in_record: true,
    };

    expect(parseConfirmationCandidates([person, unsure])).toBeNull();
  });

  it.each([
    ["draft_idがない", { ...person, draft_id: undefined }],
    ["textが文字列でない", { ...person, text: 1 }],
    ["分類が未知の値", { ...person, category: "other" }],
    [
      "include_in_recordが真偽値でない",
      { ...person, include_in_record: "true" },
    ],
    ["オブジェクトでない", "候補"],
    ["null", null],
  ])("%sの候補を含むときは、部分採用せずnullを返す", (_name, broken) => {
    expect(parseConfirmationCandidates([person, broken])).toBeNull();
  });
});
