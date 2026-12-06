import { describe, expect, it } from "vitest";

import type { PersonSummary } from "@/types/api/persons";

import { resolveEntry } from "./resolve-entry";

function createPerson(id: string): PersonSummary {
  return { id, display_name: `呼び名-${id}`, relationship: "mother" };
}

describe("resolveEntry", () => {
  describe("保存済みIDが本人一覧に存在する場合", () => {
    it("本人が1名なら、その本人のホームへ進む", () => {
      const result = resolveEntry([createPerson("a")], "a");

      expect(result).toEqual({ destination: "home", personId: "a" });
    });

    it("本人が2名以上でも、選択画面を経由せず前回の本人のホームへ進む", () => {
      const persons = [createPerson("a"), createPerson("b")];

      expect(resolveEntry(persons, "b")).toEqual({
        destination: "home",
        personId: "b",
      });
    });

    it("本人が3名でも、前回の本人のホームへ進む", () => {
      const persons = [createPerson("a"), createPerson("b"), createPerson("c")];

      expect(resolveEntry(persons, "c")).toEqual({
        destination: "home",
        personId: "c",
      });
    });
  });

  describe("保存済みIDがない場合", () => {
    it("本人が0名なら、本人登録へ進む", () => {
      expect(resolveEntry([], null)).toEqual({ destination: "register" });
    });

    it("本人が1名なら、その本人のホームへ進む", () => {
      expect(resolveEntry([createPerson("a")], null)).toEqual({
        destination: "home",
        personId: "a",
      });
    });

    it("本人が2名なら、本人選択へ進む", () => {
      const persons = [createPerson("a"), createPerson("b")];

      expect(resolveEntry(persons, null)).toEqual({ destination: "select" });
    });

    it("本人が3名なら、本人選択へ進む", () => {
      const persons = [createPerson("a"), createPerson("b"), createPerson("c")];

      expect(resolveEntry(persons, null)).toEqual({ destination: "select" });
    });
  });

  describe("保存済みIDが本人一覧に存在しない場合は、保存値なしと同じ扱い", () => {
    it("本人が0名なら、本人登録へ進む", () => {
      expect(resolveEntry([], "deleted")).toEqual({ destination: "register" });
    });

    it("本人が1名なら、一覧にいる本人のホームへ進む", () => {
      expect(resolveEntry([createPerson("a")], "deleted")).toEqual({
        destination: "home",
        personId: "a",
      });
    });

    it("本人が2名以上なら、本人選択へ進む(保存値の本人は選ばない)", () => {
      const persons = [createPerson("a"), createPerson("b")];

      expect(resolveEntry(persons, "deleted")).toEqual({
        destination: "select",
      });
    });
  });
});
