import type { ReactNode } from "react";

type OptionButtonProps = {
  selected: boolean;
  onClick: () => void;
  // 何番目の選択肢か(0から)。左の縦線の色を、順に変えて見分けやすくする
  index?: number;
  children: ReactNode;
};

// 左の縦線の色(UI-019のメニューと同じ並び)。
// Tailwindは、classを文字列のまま探すため、完成した形で書く
const BAR_CLASS_NAMES = [
  "border-l-coral",
  "border-l-sage",
  "border-l-mustard",
] as const;

// 会話開始前の選択画面(UI-006〜UI-009)で、1件を選ぶための選択肢。
// 選択中かどうかはaria-pressedで支援技術にも伝える
export function OptionButton({
  selected,
  onClick,
  index = 0,
  children,
}: OptionButtonProps) {
  const bar = BAR_CLASS_NAMES[index % BAR_CLASS_NAMES.length];

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`min-h-14 w-full rounded-lg border border-l-4 px-4 py-3 text-left text-lg shadow-sm [word-break:auto-phrase] transition-colors hover:bg-primary-light ${bar} ${
        selected
          ? "border-accent-border bg-primary-light font-bold"
          : "border-border bg-surface font-semibold"
      }`}
    >
      {children}
    </button>
  );
}
