"use client";

import {
  IconBadge,
  type IconName,
  type IconTone,
} from "@/components/brand/IconBadge";
import { Illustration } from "@/components/brand/Illustration";

type MenuDrawerProps = {
  open: boolean;
  onClose: () => void;
  onAbout?: () => void;
  onEditProfile?: () => void;
  onSwitchPerson?: () => void;
  onPlan?: () => void;
  onLogout?: () => void;
};

export function MenuDrawer({
  open,
  onClose,
  onAbout,
  onEditProfile,
  onSwitchPerson,
  onPlan,
  onLogout,
}: MenuDrawerProps) {
  if (!open) {
    return null;
  }

  // 項目ごとに、左の縦線の色を順に変えて、見分けやすくする(完成想定のとおり)。
  // Tailwindは、classを文字列のまま探すため、完成した形で書く
  // icon・tone：項目名の左に置く、丸いアイコン(飾り)の種類と色
  // parts：長い項目名を、折り返してよい位置で分けたもの(省略すると、読点で分ける)
  const menuItems: {
    label: string;
    parts?: string[];
    onClick?: () => void;
    bar: string;
    icon: IconName;
    tone: IconTone;
  }[] = [
    {
      label: "人生会議（ACP）と、このアプリについて",
      onClick: onAbout,
      bar: "border-l-coral",
      icon: "talk",
      tone: "coral",
    },
    {
      label: "お話しする方のプロフィールを編集",
      parts: ["お話しする方の", "プロフィールを編集"],
      onClick: onEditProfile,
      bar: "border-l-sage",
      icon: "user",
      tone: "sage",
    },
    {
      label: "記録を見る方を切り替える",
      onClick: onSwitchPerson,
      bar: "border-l-mustard",
      icon: "switch",
      tone: "mustard",
    },
    {
      label: "プランを確認する",
      onClick: onPlan,
      bar: "border-l-coral",
      icon: "card",
      tone: "coral",
    },
    {
      label: "ログアウト",
      onClick: onLogout,
      bar: "border-l-sage",
      icon: "logout",
      tone: "sage",
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="メニュー・設定"
        className="h-full w-full bg-background p-6 shadow-xl sm:max-w-sm"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">メニュー・設定</h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="メニューを閉じる"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border-2 border-accent-border bg-surface text-foreground hover:bg-primary-light"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <nav aria-label="設定メニュー" className="mt-6">
          <ul className="flex flex-col gap-3">
            {menuItems.map((item) => (
              <li key={item.label}>
                <button
                  type="button"
                  onClick={item.onClick}
                  className={`flex min-h-15 w-full items-center gap-3 rounded-lg border border-l-4 border-border bg-surface px-4 py-3 text-left text-lg font-bold text-foreground shadow-sm [word-break:auto-phrase] transition-colors hover:bg-primary-light ${item.bar}`}
                >
                  <IconBadge icon={item.icon} tone={item.tone} />
                  {/* 長い項目名は、まとまりの位置(読点など)で折り返し、「このアプリについて」や
                      「編集」だけが次の行に落ちないようにする(ボタンの名前は変わらない) */}
                  <span>
                    {(item.parts ?? item.label.split(/(?<=、)/)).map((part) => (
                      <span key={part} className="inline-block">
                        {part}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* 項目の下の空いた場所に、会話のイラスト(飾り) */}
        <div className="mt-10 flex justify-center">
          <Illustration />
        </div>
      </aside>
    </div>
  );
}
