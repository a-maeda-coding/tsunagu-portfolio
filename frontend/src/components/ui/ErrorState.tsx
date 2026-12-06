type ErrorStateProps = {
  title?: string;
  message?: string;
};

export function ErrorState({
  title = "エラーが発生しました",
  message = "時間をおいて、もう一度お試しください。",
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-error bg-error-background px-4 py-4"
    >
      <p className="font-semibold text-error">{title}</p>
      <p className="mt-1 text-sm text-foreground [word-break:auto-phrase]">
        {message}
      </p>
    </div>
  );
}
