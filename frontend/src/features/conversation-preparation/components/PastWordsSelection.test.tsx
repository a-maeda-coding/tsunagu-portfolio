import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PastWord } from "@/types/api/past-words";

import { PastWordsSelection } from "./PastWordsSelection";

const PAST_WORDS: PastWord[] = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    text: "架空のことば1",
    recorded_at: "2026-09-17T10:00:00+09:00",
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    text: "架空のことば2",
    // 日本時間では9月11日になるUTCの日時
    recorded_at: "2026-09-10T16:00:00Z",
  },
  {
    id: "33333333-3333-3333-3333-333333333333",
    text: "架空のことば3",
    recorded_at: "2026-09-01T10:00:00+09:00",
  },
];

function renderPastWords(
  props: Partial<Parameters<typeof PastWordsSelection>[0]> = {},
) {
  const onProceed = vi.fn();
  const onRetry = vi.fn();
  render(
    <PastWordsSelection
      status="ready"
      pastWords={PAST_WORDS}
      initialSelectedId={null}
      onProceed={onProceed}
      onRetry={onRetry}
      {...props}
    />,
  );
  return { onProceed, onRetry };
}

function candidate(text: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(text) });
}

describe("PastWordsSelection", () => {
  it("過去の発言であることが分かる見出しと案内文を表示する", () => {
    renderPastWords();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "以前の「大切なことば」",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/以前、ご本人が話していたことばです。/),
    ).toBeInTheDocument();
  });

  it("以前のことばが育っていく、木のイラストを、飾りとして表示する", () => {
    renderPastWords();

    expect(
      document.querySelector('svg[data-illustration="tree"]'),
    ).toHaveAttribute("aria-hidden", "true");
  });

  it("各候補の本文と、日本時間の記録日を表示する", () => {
    renderPastWords();

    expect(candidate("架空のことば1")).toHaveTextContent("2026年9月17日の記録");
    expect(candidate("架空のことば2")).toHaveTextContent("2026年9月11日の記録");
  });

  it("候補は最大3件まで表示する", () => {
    renderPastWords({
      pastWords: [
        ...PAST_WORDS,
        {
          id: "44444444-4444-4444-4444-444444444444",
          text: "架空のことば4",
          recorded_at: "2026-08-01T10:00:00+09:00",
        },
      ],
    });

    expect(screen.queryByText("架空のことば4")).toBeNull();
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(3);
  });

  it("本文をHTMLとして解釈せず、文字列として表示する", () => {
    renderPastWords({
      pastWords: [{ ...PAST_WORDS[0], text: "<b>架空のタグ</b>" }],
    });

    expect(screen.getByText("<b>架空のタグ</b>")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
  });

  it("1件選択して進む", () => {
    const { onProceed } = renderPastWords();

    fireEvent.click(candidate("架空のことば2"));
    fireEvent.click(screen.getByRole("button", { name: "選んだことばで進む" }));

    expect(onProceed).toHaveBeenCalledWith(PAST_WORDS[1]);
  });

  it("複数選択はできず、別の候補を押すと選択が切り替わる", () => {
    renderPastWords();

    fireEvent.click(candidate("架空のことば1"));
    fireEvent.click(candidate("架空のことば2"));

    expect(candidate("架空のことば1")).toHaveAttribute("aria-pressed", "false");
    expect(candidate("架空のことば2")).toHaveAttribute("aria-pressed", "true");
  });

  it("選択中の候補をもう一度押すと選択を解除する", () => {
    renderPastWords();

    fireEvent.click(candidate("架空のことば1"));
    fireEvent.click(candidate("架空のことば1"));

    expect(candidate("架空のことば1")).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("button", { name: "選んだことばで進む" }),
    ).toBeDisabled();
  });

  it("未選択では「選んだことばで進む」を押せない", () => {
    renderPastWords();

    expect(
      screen.getByRole("button", { name: "選んだことばで進む" }),
    ).toBeDisabled();
  });

  it("選択せずに進む", () => {
    const { onProceed } = renderPastWords();

    fireEvent.click(candidate("架空のことば1"));
    fireEvent.click(screen.getByRole("button", { name: "選択せずに進む" }));

    expect(onProceed).toHaveBeenCalledWith(null);
  });

  it("戻ってきた場合は、前回選択していた候補を選択済みで表示する", () => {
    renderPastWords({ initialSelectedId: PAST_WORDS[2].id });

    expect(candidate("架空のことば3")).toHaveAttribute("aria-pressed", "true");
  });

  it("前回の選択が今回の候補にない場合は、未選択で表示する", () => {
    renderPastWords({
      initialSelectedId: "99999999-9999-9999-9999-999999999999",
    });

    expect(
      screen.getByRole("button", { name: "選んだことばで進む" }),
    ).toBeDisabled();
  });

  it("読み込み中は候補を表示しない", () => {
    renderPastWords({ status: "loading", pastWords: [] });

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("取得に失敗した場合は、利用できないことを案内して再取得できる", () => {
    const { onRetry } = renderPastWords({ status: "error", pastWords: [] });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "現在、以前の記録を利用できません。",
    );

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
