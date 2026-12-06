import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AcpItem } from "@/types/api/acp-masters";

import { ItemSelection } from "./ItemSelection";

// DB設計6.8 テーマ①の小項目(並び順の確認のため、あえて順不同で渡す)
const SUBTOPICS: AcpItem[] = [
  {
    id: 2,
    code: "theme_1_item_2",
    name: "大切な人とのつながり",
    item_type: "subtopic",
    sort_order: 2,
  },
  {
    id: 1,
    code: "theme_1_item_1",
    name: "大切にしている時間や過ごし方",
    item_type: "subtopic",
    sort_order: 1,
  },
  {
    id: 3,
    code: "theme_1_item_3",
    name: "自分らしいと感じること",
    item_type: "subtopic",
    sort_order: 3,
  },
];

// DB設計6.8 テーマ⑤のSTEP
const STEPS: AcpItem[] = [
  {
    id: 16,
    code: "theme_5_step_1",
    name: "「もしものとき」について考えた経験",
    item_type: "step",
    sort_order: 1,
  },
  {
    id: 17,
    code: "theme_5_step_2",
    name: "重い病気になっても大切にしたいこと",
    item_type: "step",
    sort_order: 2,
  },
  {
    id: 18,
    code: "theme_5_step_3",
    name: "自分らしく過ごすうえで大切なこと・つらいと感じる状態",
    item_type: "step",
    sort_order: 3,
  },
  {
    id: 19,
    code: "theme_5_step_4",
    name: "命の長さと過ごし方について大切にしたいこと",
    item_type: "step",
    sort_order: 4,
  },
];

const STEP_GUIDE = "初めて話すときはSTEP1から。";

function renderItemSelection(
  props: Partial<Parameters<typeof ItemSelection>[0]> = {},
) {
  const onSelect = vi.fn();
  const onRetry = vi.fn();
  render(
    <ItemSelection
      status="ready"
      items={SUBTOPICS}
      selectedItemId={null}
      onSelect={onSelect}
      onRetry={onRetry}
      {...props}
    />,
  );
  return { onSelect, onRetry };
}

function optionTexts(): string[] {
  return screen
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
}

describe("ItemSelection", () => {
  describe("UI-007 小項目選択", () => {
    it("見出しは「話してみたいことを選ぶ」で、「小項目」という語を表示しない", () => {
      renderItemSelection();

      expect(
        screen.getByRole("heading", {
          level: 1,
          name: "話してみたいことを選ぶ",
        }),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("小項目");
    });

    it("小項目をsort_order順に、正式名称で表示する", () => {
      renderItemSelection();

      expect(optionTexts()).toEqual([
        "大切にしている時間や過ごし方",
        "大切な人とのつながり",
        "自分らしいと感じること",
      ]);
    });

    it("STEP用の補足文・STEP表記を表示しない", () => {
      renderItemSelection();

      expect(screen.queryByText(STEP_GUIDE, { exact: false })).toBeNull();
      expect(document.body.textContent).not.toContain("STEP");
    });

    it("選ぶ・案内を表す、道しるべのイラストを、飾りとして表示する", () => {
      renderItemSelection();

      expect(
        document.querySelector('svg[data-illustration="signpost"]'),
      ).toHaveAttribute("aria-hidden", "true");
    });

    it("選択した小項目を渡す", () => {
      const { onSelect } = renderItemSelection();

      fireEvent.click(
        screen.getByRole("button", { name: "大切な人とのつながり" }),
      );

      expect(onSelect).toHaveBeenCalledWith(SUBTOPICS[0]);
    });
  });

  describe("UI-008 STEP選択", () => {
    it("少しずつ進むことを表す、星座のイラストを、飾りとして表示する", () => {
      renderItemSelection({ items: STEPS });

      expect(
        document.querySelector('svg[data-illustration="stars"]'),
      ).toHaveAttribute("aria-hidden", "true");
    });

    it("同じ見出しと、STEP用の補足文を表示する", () => {
      renderItemSelection({ items: STEPS });

      expect(
        screen.getByRole("heading", {
          level: 1,
          name: "話してみたいことを選ぶ",
        }),
      ).toBeInTheDocument();
      expect(screen.getByText(STEP_GUIDE, { exact: false })).toHaveTextContent(
        "初めて話すときはSTEP1から。その後は、ご本人との会話の流れに合わせて進めていきます。",
      );
    });

    it("STEP番号の補助表記と正式名称をsort_order順に表示する", () => {
      renderItemSelection({ items: [...STEPS].reverse() });

      expect(optionTexts()).toEqual([
        "STEP1「もしものとき」について考えた経験",
        "STEP2重い病気になっても大切にしたいこと",
        "STEP3自分らしく過ごすうえで大切なこと・つらいと感じる状態",
        "STEP4命の長さと過ごし方について大切にしたいこと",
      ]);
    });

    it("STEP1以外も最初から選択でき、完了・進捗を表示しない", () => {
      const { onSelect } = renderItemSelection({ items: STEPS });

      fireEvent.click(
        screen.getByRole("button", { name: /命の長さと過ごし方/ }),
      );

      expect(onSelect).toHaveBeenCalledWith(STEPS[3]);
      expect(document.body.textContent).not.toMatch(/完了|進捗|達成/);
    });
  });

  it("選択中の項目をaria-pressedで示す", () => {
    renderItemSelection({ selectedItemId: 3 });

    expect(
      screen.getByRole("button", { name: "自分らしいと感じること" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("読み込み中は選択肢を表示しない", () => {
    renderItemSelection({ status: "loading", items: [] });

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("取得に失敗した場合は再取得できる", () => {
    const { onRetry } = renderItemSelection({ status: "error", items: [] });

    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
