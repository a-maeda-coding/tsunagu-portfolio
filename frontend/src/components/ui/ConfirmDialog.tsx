"use client";

import { getButtonClassName } from "./Button";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  items?: readonly string[];
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: "primary" | "danger";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  open,
  title,
  message,
  items = [],
  confirmLabel = "実行する",
  cancelLabel = "キャンセル",
  confirmVariant = "primary",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
        className="w-full max-w-md rounded-xl bg-surface p-6 shadow-lg"
      >
        <h2
          id="confirm-dialog-title"
          className="text-lg font-semibold text-foreground"
        >
          {title}
        </h2>

        <div
          id="confirm-dialog-description"
          className="mt-3 text-sm leading-6 text-muted [word-break:auto-phrase]"
        >
          <p>{message}</p>
          {items.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={getButtonClassName("secondary")}
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={getButtonClassName(confirmVariant)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
