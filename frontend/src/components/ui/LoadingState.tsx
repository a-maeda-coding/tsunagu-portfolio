type LoadingStateProps = {
  message?: string;
};

export function LoadingState({
  message = "読み込み中です...",
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 py-10 text-center"
    >
      <div
        aria-hidden="true"
        className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary"
      />
      <p className="text-sm text-muted">{message}</p>
    </div>
  );
}
