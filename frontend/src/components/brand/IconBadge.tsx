import type { ReactNode } from "react";

// 箇条書き・メニュー項目の左に置く、丸いアイコン(飾り)。
// 意味は、隣の文字が伝えるため、アイコンは支援技術には読ませない
export type IconName =
  "talk" | "note" | "link" | "user" | "switch" | "card" | "logout";

export type IconTone = "coral" | "mustard" | "sage";

const TONE_CLASS_NAMES: Record<IconTone, string> = {
  coral: "bg-coral-light",
  mustard: "bg-mustard-light",
  sage: "bg-sage-light",
};

const strokeProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const ICONS: Record<IconName, ReactNode> = {
  talk: <path d="M4 5h16v11H9l-5 4z" {...strokeProps} />,
  // 開いたノート(「大切なことば」を記録して残す)
  note: (
    <path
      d="M12 6C10 4.5 7 4 4 4.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6zM12 6v14.5"
      {...strokeProps}
    />
  ),
  link: (
    <>
      <path
        d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"
        {...strokeProps}
      />
      <path
        d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
        {...strokeProps}
      />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" {...strokeProps} />
      <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" {...strokeProps} />
    </>
  ),
  switch: <path d="M7 7h12l-3-3M17 17H5l3 3" {...strokeProps} />,
  card: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" {...strokeProps} />
      <path d="M3 10h18" {...strokeProps} />
    </>
  ),
  logout: <path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9" {...strokeProps} />,
};

type IconBadgeProps = {
  icon: IconName;
  tone: IconTone;
};

export function IconBadge({ icon, tone }: IconBadgeProps) {
  return (
    <span
      aria-hidden="true"
      data-icon={icon}
      className={`flex h-9 w-9 flex-none items-center justify-center rounded-full ${
        icon === "note" ? "text-accent-border" : "text-muted"
      } ${TONE_CLASS_NAMES[tone]}`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" focusable="false">
        {ICONS[icon]}
      </svg>
    </span>
  );
}
