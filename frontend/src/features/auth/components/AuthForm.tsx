"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { Button } from "@/components/ui/Button";

import { getAuthErrorMessage, type AuthMode } from "../auth-flow";
import { useAuth } from "./AuthProvider";

// 入力欄の見た目。枠線・背景は、他の画面と同じ共通の色を使う
const inputClassName =
  "min-h-12 rounded-lg border border-accent-border bg-surface px-3 py-2";

// DB同期後の遷移先。GET /personsによる本人の復元・人数別の分岐(画面設計6.3)は
// 本人選択(#62)が担当する。URLは#62と調整のうえ確定する
export const AFTER_AUTH_PATH = "/persons";

const COPY: Record<
  AuthMode,
  {
    title: string;
    submit: string;
    submitting: string;
    switchText: string;
    switchLabel: string;
    switchHref: string;
    passwordAutoComplete: string;
  }
> = {
  signUp: {
    title: "会員登録",
    submit: "会員登録",
    submitting: "登録しています…",
    switchText: "アカウントをお持ちの方は",
    switchLabel: "ログイン",
    switchHref: "/login",
    passwordAutoComplete: "new-password",
  },
  signIn: {
    title: "ログイン",
    submit: "ログイン",
    submitting: "ログインしています…",
    switchText: "はじめての方は",
    switchLabel: "会員登録",
    switchHref: "/signup",
    passwordAutoComplete: "current-password",
  },
};

export function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const { signUp, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const copy = COPY[mode];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // 二重送信を防止する
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await (mode === "signUp" ? signUp : signIn)(email, password);
      router.replace(AFTER_AUTH_PATH);
    } catch (error) {
      // 入力内容は保持したままエラーを案内する
      setErrorMessage(getAuthErrorMessage(error, mode));
      setIsSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12">
      <h1 className="text-2xl font-semibold">{copy.title}</h1>
      <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">メールアドレス</span>
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={isSubmitting}
            className={inputClassName}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">パスワード</span>
          <input
            type="password"
            name="password"
            autoComplete={copy.passwordAutoComplete}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSubmitting}
            className={inputClassName}
          />
        </label>
        {errorMessage && (
          <p role="alert" className="text-sm text-error">
            {errorMessage}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? copy.submitting : copy.submit}
        </Button>
      </form>
      <p className="text-sm">
        {copy.switchText}
        <Link
          href={copy.switchHref}
          className="font-semibold text-accent underline"
        >
          {copy.switchLabel}
        </Link>
      </p>
      {/* 下の空いた場所に、イラスト(飾り)。ログインは鍵、会員登録は新しいつぼみ */}
      <IllustrationSpace name={mode === "signUp" ? "bud" : "key"} />
    </main>
  );
}
