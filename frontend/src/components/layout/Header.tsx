import { Logo } from "@/components/brand/Logo";

// ヘッダーの右端に、画面ごとの操作を差し込む場所のid。
// 本人ホーム(UI-005)の「メニュー」だけが使う(画面設計4.2)
export const HEADER_ACTION_ID = "header-action";

export function Header() {
  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        {/* ロゴは飾り。アプリ名は、右の文字で伝える */}
        <p className="flex items-center gap-2 text-2xl font-bold text-foreground">
          <Logo />
          つなぐ
        </p>
        <div id={HEADER_ACTION_ID} />
      </div>
    </header>
  );
}
