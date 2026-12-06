import { useId, type ReactNode } from "react";

// カードの色。主ボタンと同じ系統の濃淡で、強調したい内容を自然に目立たせる。
// coral：おすすめの話しかけ方 / sage：次の一歩・あなたの気づき / mustard：大切なことば
export type AccentTone = "coral" | "sage" | "mustard";

// Tailwindは、classを文字列のまま探して使う。
// `border-${tone}`のように組み立てると見つけられないため、完成した形で書く
const toneClassNames: Record<AccentTone, string> = {
  coral: "border-coral bg-coral-light",
  sage: "border-sage bg-sage-light",
  mustard: "border-mustard bg-mustard-light",
};

// 左に縦線、背景に淡い色を付けたカード1枚(UI-011・UI-014で使う)。
// 折り返しは、日本語の文節の切れ目で行う(対応していないブラウザでは通常どおり)。
// 「行の長さをそろえる(text-balance)」は、「どんな／ふうに」のように
// 文節の途中で切れることがあったため、使わない
export function AccentCard({
  tone,
  children,
}: {
  tone: AccentTone;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-lg border-l-4 px-4 py-4 [word-break:auto-phrase] ${toneClassNames[tone]}`}
    >
      {children}
    </div>
  );
}

// 見出し(カードの外)と、その下に並ぶカードのまとまり。
// 色だけに頼らず、見出しの文字でも内容を区別できる
export function AccentSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  // 見出しをsectionの名前として結びつける(複数のまとまりが並んでも、IDが重ならない)
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-xl font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}
