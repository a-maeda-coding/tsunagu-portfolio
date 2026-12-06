import { describe, expect, it } from "vitest";

import {
  CONVERSATION_COMPLETE_PATH,
  CONVERSATION_CONFIRMATION_PATH,
  CONVERSATION_REFLECTION_PATH,
} from "./paths";

// #70・#71・#72で合意した画面パス(Discussion #125)。
// 他のIssueが遷移先として参照するため、値の変更に気づけるようにする
describe("会話の画面パス", () => {
  it("UI-012・UI-014・UI-015のパスが、合意した値である", () => {
    expect(CONVERSATION_REFLECTION_PATH).toBe("/conversation/reflection");
    expect(CONVERSATION_CONFIRMATION_PATH).toBe("/conversation/confirmation");
    expect(CONVERSATION_COMPLETE_PATH).toBe("/conversation/complete");
  });
});
