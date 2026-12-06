type EmptyStateProps = {
  title?: string;
  message?: string;
};

export function EmptyState({
  title = "表示する内容がありません",
  message = "まだデータが登録されていません。",
}: EmptyStateProps) {
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-8 text-center">
      <p className="font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted">{message}</p>
    </div>
  );
}
