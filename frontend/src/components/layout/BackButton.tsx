"use client";

import { useRouter } from "next/navigation";

type BackButtonProps = {
  label?: string;
};

export function BackButton({ label = "戻る" }: BackButtonProps) {
  const router = useRouter();

  return (
    <button
      type="button"
      onClick={() => router.back()}
      className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-2 py-1 text-base font-bold text-foreground transition-colors hover:bg-primary-light"
    >
      <span aria-hidden="true">←</span>
      {label}
    </button>
  );
}
