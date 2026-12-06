type LogoProps = {
  className?: string;
};

// 「つなぐ」のロゴマーク。ピンク(後ろ)とグリーン(手前)の、2つの吹き出し。
// 飾りのため、支援技術には読ませない(アプリ名は、隣の文字で伝える)
export function Logo({ className = "h-7 w-8" }: LogoProps) {
  return (
    <svg
      viewBox="0 0 60 52"
      aria-hidden="true"
      focusable="false"
      data-testid="logo"
      className={className}
    >
      <rect x="2" y="2" width="34" height="24" rx="10" className="fill-coral" />
      <path d="M10 24 L8 34 L19 25Z" className="fill-coral" />
      <rect
        x="22"
        y="20"
        width="34"
        height="24"
        rx="10"
        className="fill-sage"
      />
      <path d="M48 42 L52 51 L41 43Z" className="fill-sage" />
    </svg>
  );
}
