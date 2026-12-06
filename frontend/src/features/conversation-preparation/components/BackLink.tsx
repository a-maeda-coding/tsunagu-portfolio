import Link from "next/link";

// 「戻る」の遷移先を画面設計どおりに固定するためのリンク。
// ブラウザ履歴に依存すると、スキップしたUI-009等へ戻ってしまうため(画面設計2.3)
export function BackLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-2 py-1 text-base font-bold text-foreground transition-colors hover:bg-primary-light"
    >
      <span aria-hidden="true">←</span>
      戻る
    </Link>
  );
}
