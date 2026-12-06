import type { ButtonHTMLAttributes, ReactNode } from "react";

// primary：主要操作(塗りつぶし)。
// secondary：戻る・キャンセル・途中離脱などの補助操作(枠線)。
// danger：取消など、取り消しにくい操作の確認ボタン(塗りつぶし。#88で追加した危険色)。
// 主要と補助は、色だけでなく、塗りと枠線の形でも区別する
export type ButtonVariant = "primary" | "secondary" | "danger";

// default：通常の大きさ(高さ56px)。
// compact：ヘッダーなど、狭い場所に置く小さめの大きさ(高さ40px)
export type ButtonSize = "default" | "compact";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  // 指定がなければprimary(既存の利用箇所の見た目を変えない)
  variant?: ButtonVariant;
  size?: ButtonSize;
};

const baseClassName =
  "inline-flex items-center justify-center rounded-lg font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const sizeClassNames: Record<ButtonSize, string> = {
  default: "min-h-14 px-6 py-3 text-lg",
  compact: "min-h-10 px-3 py-1 text-base",
};

const variantClassNames: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  secondary:
    "border-2 border-accent-border bg-surface text-foreground hover:bg-primary-light",
  danger: "bg-danger text-white hover:bg-danger-hover",
};

// ボタンの見た目のclass。Linkをボタンのように見せたい場合にも使い、
// 主要・補助の見た目をButtonとそろえる
export function getButtonClassName(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "default",
): string {
  return `${baseClassName} ${sizeClassNames[size]} ${variantClassNames[variant]}`;
}

export function Button({
  children,
  className = "",
  disabled,
  variant = "primary",
  size = "default",
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled}
      className={`${getButtonClassName(variant, size)} ${className}`}
    >
      {children}
    </button>
  );
}
