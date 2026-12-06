import type { ReactNode } from "react";

// 画面の空いた場所に置く、小さなイラスト(飾り)。
// 色は、共通の5色(背景・主ボタン・補助枠・コーラル・セージ)の範囲に収める。
//   bubbles  ：会話(トップ・メニュー。グリーンの吹き出しに白いドット)
//   tree     ：世代をつなぐ・成長(以前の「大切なことば」)
//   house    ：ご家族・安心(本人の編集。屋根に丸い窓)
//   people   ：ご本人とご家族(本人の選択。上にふきだし)
//   coin     ：お金・プラン(プラン画面。手前のコインにチェック)
//   key      ：ログインして入る(ログイン)
//   bud      ：これから育つ・はじめる(会員登録)
//   stars    ：点をつないで、少しずつ進む(STEP選択)
//   signpost ：選ぶ・案内(項目選択)
//   book     ：ことばを書く(きっかけ入力)
//   hourglass：しばらく待つ(利用制限の案内)
//   pen      ：記録を書き残した(保存完了。ペンに小さなチェック)
// ハート(♡)は、特定の印象を避けるため、使わない。
export type IllustrationName =
  | "bubbles"
  | "tree"
  | "house"
  | "people"
  | "coin"
  | "key"
  | "bud"
  | "stars"
  | "signpost"
  | "book"
  | "hourglass"
  | "pen";

// どのイラストにも共通の、背景の丸と、まわりの小さな点
function Backdrop() {
  return (
    <>
      <circle cx="105" cy="62" r="52" className="fill-primary-light" />
      <circle cx="30" cy="30" r="7" className="fill-mustard" opacity=".7" />
      <circle cx="186" cy="26" r="5" className="fill-coral" opacity=".8" />
      <circle cx="178" cy="92" r="6" className="fill-sage" opacity=".8" />
    </>
  );
}

const SHAPES: Record<IllustrationName, ReactNode> = {
  bubbles: (
    <>
      <rect
        x="44"
        y="22"
        width="84"
        height="52"
        rx="22"
        className="fill-coral"
      />
      <path d="M62 70 L54 92 L86 72Z" className="fill-coral" />
      <rect
        x="84"
        y="46"
        width="84"
        height="52"
        rx="22"
        className="fill-sage"
      />
      <path d="M148 94 L160 112 L128 96Z" className="fill-sage" />
      <circle cx="114" cy="72" r="3.4" className="fill-surface" />
      <circle cx="126" cy="72" r="3.4" className="fill-surface" />
      <circle cx="138" cy="72" r="3.4" className="fill-surface" />
    </>
  ),
  tree: (
    <>
      <ellipse
        cx="105"
        cy="106"
        rx="44"
        ry="6"
        className="fill-mustard"
        opacity=".35"
      />
      <rect
        x="98"
        y="66"
        width="14"
        height="40"
        rx="5"
        className="fill-mustard"
      />
      <circle cx="105" cy="48" r="30" className="fill-sage" />
      <circle cx="80" cy="62" r="20" className="fill-sage" />
      <circle cx="130" cy="62" r="20" className="fill-sage" />
      <circle cx="96" cy="42" r="6" className="fill-coral" />
      <circle cx="120" cy="52" r="5.5" className="fill-coral" />
      <circle cx="84" cy="66" r="5" className="fill-coral" />
      <circle cx="126" cy="70" r="4.5" className="fill-surface" />
    </>
  ),
  house: (
    <>
      <rect
        x="66"
        y="58"
        width="78"
        height="46"
        rx="8"
        className="fill-mustard"
      />
      <path
        d="M56 62 L105 22 L154 62Z"
        className="fill-coral stroke-coral"
        strokeWidth="8"
        strokeLinejoin="round"
      />
      <rect
        x="94"
        y="78"
        width="22"
        height="26"
        rx="11"
        className="fill-sage"
      />
      {/* 屋根の小さな丸い窓 */}
      <circle cx="105" cy="50" r="7" className="fill-surface" />
    </>
  ),
  people: (
    <>
      <circle cx="82" cy="50" r="14" className="fill-coral" />
      <rect
        x="62"
        y="68"
        width="40"
        height="38"
        rx="19"
        className="fill-coral"
      />
      <circle cx="130" cy="46" r="14" className="fill-sage" />
      <rect
        x="110"
        y="64"
        width="40"
        height="42"
        rx="19"
        className="fill-sage"
      />
      {/* ふたりの上の、小さなふきだし(ふたりが話している) */}
      <rect
        x="92"
        y="14"
        width="30"
        height="20"
        rx="9"
        className="fill-mustard"
      />
      <path d="M104 32l-4 8 10-6z" className="fill-mustard" />
      <circle cx="101" cy="24" r="2" className="fill-surface" />
      <circle cx="107" cy="24" r="2" className="fill-surface" />
      <circle cx="113" cy="24" r="2" className="fill-surface" />
    </>
  ),
  coin: (
    <>
      <circle cx="122" cy="56" r="28" className="fill-mustard" />
      <circle
        cx="122"
        cy="56"
        r="19"
        className="fill-none stroke-surface"
        strokeWidth="3"
        opacity=".8"
      />
      <circle cx="90" cy="72" r="30" className="fill-primary-hover" />
      <circle
        cx="90"
        cy="72"
        r="21"
        className="fill-none stroke-surface"
        strokeWidth="3"
        opacity=".8"
      />
      <path
        d="M80 72l7 7 14-15"
        className="fill-none stroke-surface"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  key: (
    <>
      <circle cx="86" cy="60" r="19" className="fill-mustard" />
      <circle cx="86" cy="60" r="7.5" className="fill-primary-light" />
      <rect
        x="102"
        y="55"
        width="52"
        height="10"
        rx="5"
        className="fill-mustard"
      />
      <rect
        x="132"
        y="64"
        width="9"
        height="13"
        rx="2"
        className="fill-mustard"
      />
      <rect
        x="146"
        y="64"
        width="9"
        height="10"
        rx="2"
        className="fill-mustard"
      />
    </>
  ),
  bud: (
    <>
      <ellipse
        cx="105"
        cy="106"
        rx="34"
        ry="5"
        className="fill-mustard"
        opacity=".4"
      />
      <path
        d="M105 106V64"
        className="fill-none stroke-sage"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <ellipse cx="105" cy="50" rx="13" ry="18" className="fill-coral" />
      <path
        d="M105 76C92 74 84 64 84 54c12 0 20 8 21 22z"
        className="fill-sage"
      />
    </>
  ),
  stars: (
    <>
      <polyline
        points="60,86 84,62 110,72 134,44 156,58"
        className="fill-none stroke-mustard"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="60" cy="86" r="6" className="fill-coral" />
      <circle cx="84" cy="62" r="7" className="fill-sage" />
      <circle cx="110" cy="72" r="8" className="fill-mustard" />
      <circle cx="134" cy="44" r="9" className="fill-coral" />
      <circle cx="156" cy="58" r="10" className="fill-sage" />
    </>
  ),
  signpost: (
    <>
      <rect
        x="101"
        y="30"
        width="8"
        height="76"
        rx="3"
        className="fill-mustard"
      />
      <path d="M76 36h52l11 9-11 9H76z" className="fill-coral" />
      <path d="M134 60H84l-11 9 11 9h50z" className="fill-sage" />
    </>
  ),
  book: (
    <>
      <path
        d="M105 36C90 28 74 28 60 32V92c14-4 30-4 45 4z"
        className="fill-sage"
      />
      <path
        d="M105 36c15-8 31-8 45-4V92c-14-4-30-4-45 4z"
        className="fill-coral"
      />
      <path d="M105 36V96" className="stroke-surface" strokeWidth="3" />
    </>
  ),
  hourglass: (
    <>
      <rect
        x="76"
        y="26"
        width="58"
        height="8"
        rx="4"
        className="fill-mustard"
      />
      <rect
        x="76"
        y="90"
        width="58"
        height="8"
        rx="4"
        className="fill-mustard"
      />
      <path
        d="M84 34h42c0 18-10 22-14 28 4 6 14 10 14 28H84c0-18 10-22 14-28-4-6-14-10-14-28z"
        className="fill-sage"
        opacity=".55"
      />
      <path d="M92 38h26c-1 7-6 10-13 10s-12-3-13-10z" className="fill-coral" />
      <path d="M92 90c2-11 8-14 13-14s11 3 13 14z" className="fill-coral" />
    </>
  ),
  pen: (
    <>
      {/* ペン(斜め)。「記録を書き残した」を表す */}
      <g transform="translate(98,60) rotate(40)">
        <rect
          x="-13"
          y="-34"
          width="26"
          height="62"
          rx="5"
          className="fill-mustard"
        />
        <path d="M-13 28h26l-13 24z" className="fill-primary-light" />
        <path d="M-6 42h12l-6 10z" className="fill-coral" />
        <rect
          x="-13"
          y="-34"
          width="26"
          height="12"
          rx="5"
          className="fill-coral"
        />
      </g>
      {/* 小さなチェック(書き終えた・保存できた) */}
      <circle cx="138" cy="88" r="15" className="fill-sage" />
      <path
        d="M130.5 88l5.25 6 10.5-11.25"
        className="fill-none stroke-surface"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
};

type IllustrationProps = {
  name?: IllustrationName;
  className?: string;
};

// イラスト本体。飾りのため、支援技術には読ませない
export function Illustration({
  name = "bubbles",
  className = "h-auto w-40",
}: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 210 116"
      aria-hidden="true"
      focusable="false"
      data-illustration={name}
      className={className}
    >
      <Backdrop />
      {SHAPES[name]}
    </svg>
  );
}

type IllustrationSpaceProps = {
  name?: IllustrationName;
  className?: string;
};

// 画面の残りの高さの中央にイラストを置く。ボタンを画面の下に寄せる画面では、
// ボタンの上の空きに入り、画面が長いときは、上下の余白(py-6)だけになる
export function IllustrationSpace({
  name = "bubbles",
  className = "",
}: IllustrationSpaceProps) {
  return (
    <div
      className={`flex flex-1 items-center justify-center py-6 ${className}`}
    >
      <Illustration name={name} />
    </div>
  );
}
