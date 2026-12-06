"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { ApiError } from "@/lib/api-client";

import { createPerson, fetchPersons } from "../api";
import { HOME_PATH, PERSON_SELECT_PATH } from "../paths";
import {
  PersonProfileForm,
  type PersonProfileValues,
} from "./PersonProfileForm";
import { usePersonSelection } from "./SelectedPersonProvider";

// 登録できる本人は最大3名。通常導線は本人選択側でプランを確認し、
// 直接表示や入力中の期限切れはBackendの再判定で拒否する。
const MAX_PERSONS = 3;

// userId：どの利用者の結果か。いまの利用者と一致するときだけ表示する。
// personCount：登録済みの本人の数(0名なら初回登録、1名以上なら本人追加)
type RegisterState =
  | { type: "loading" }
  | { type: "error"; userId: string }
  | { type: "ready"; userId: string; personCount: number };

function getRegisterErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "PERSON_LIMIT_REACHED") {
      return "登録できる本人は最大3名です。";
    }
    if (error.code === "FAMILY_PLAN_REQUIRED") {
      return "新しい方を登録するには、つなぐプラスが必要です。本人選択画面からプランをご確認ください。";
    }
    if (error.status === 422) {
      return "入力内容を確認してください。";
    }
  }
  return "登録できませんでした。入力内容は残っています。時間をおいて、もう一度お試しください。";
}

// UI-004 本人プロフィール登録(画面設計6.4。登録モード)。
// 本人が0名なら「初回登録」、1名以上なら「本人追加」の文脈になる
export function PersonRegister() {
  const { push, replace } = useRouter();
  const { status, user, getIdToken, signOut } = useAuth();
  const userId = user?.uid ?? null;
  const { selectPerson } = usePersonSelection();
  const [state, setState] = useState<RegisterState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // ログアウトの移動先はトップ(画面設計6.4)。未ログイン時に/loginへ移す処理と競合させない
  const isSigningOut = useRef(false);

  const visibleState: RegisterState =
    state.type !== "loading" && state.userId === userId
      ? state
      : { type: "loading" };

  useEffect(() => {
    if (status === "signedOut") {
      if (!isSigningOut.current) {
        replace("/login");
      }
      return;
    }
    if (status !== "signedIn" || userId === null) {
      return;
    }

    let cancelled = false;

    async function run(currentUserId: string) {
      try {
        const token = await getIdToken();
        const persons = await fetchPersons(token);
        if (cancelled) {
          return;
        }

        // すでに上限なら、登録画面を表示せず、本人選択へ戻す(画面設計6.18)
        if (persons.length >= MAX_PERSONS) {
          replace(PERSON_SELECT_PATH);
          return;
        }

        setState({
          type: "ready",
          userId: currentUserId,
          personCount: persons.length,
        });
      } catch {
        if (!cancelled) {
          setState({ type: "error", userId: currentUserId });
        }
      }
    }

    void run(userId);

    return () => {
      cancelled = true;
    };
  }, [status, userId, getIdToken, replace, attempt]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  // 登録に成功したら、登録した本人を選択して(前回の本人としても保存して)ホームへ進む。
  // 失敗したときは、入力内容を保持したまま、エラーを案内する
  async function handleSubmit(values: PersonProfileValues) {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const token = await getIdToken();
      const person = await createPerson(token, {
        display_name: values.displayName,
        relationship: values.relationship,
      });
      selectPerson(person.id);
      replace(HOME_PATH);
    } catch (error) {
      setSubmitError(getRegisterErrorMessage(error));
      setIsSubmitting(false);
    }
  }

  async function handleLogout() {
    isSigningOut.current = true;
    try {
      await signOut();
      replace("/");
    } catch {
      isSigningOut.current = false;
    }
  }

  return (
    <PageLayout>
      {visibleState.type === "loading" && <LoadingState />}
      {visibleState.type === "error" && (
        <div className="flex flex-col gap-4 sm:items-start">
          <ErrorState
            title="本人の情報を取得できませんでした"
            message="通信環境を確認して、もう一度お試しください。"
          />
          <Button onClick={handleRetry}>もう一度試す</Button>
        </div>
      )}
      {visibleState.type === "ready" && (
        <div className="flex flex-1 flex-col gap-6">
          <h1 className="text-2xl font-semibold">お話しする方の登録</h1>
          <p className="text-muted">
            これからお話ししたり、「大切なことば」を記録したりする方について教えてください。普段の呼び名と、あなたとの関係を登録します。
          </p>
          <PersonProfileForm
            submitLabel="この方を登録する"
            submittingLabel="登録しています…"
            isSubmitting={isSubmitting}
            errorMessage={submitError}
            onSubmit={handleSubmit}
            secondaryAction={
              visibleState.personCount === 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleLogout}
                >
                  登録せずログアウト
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => push(PERSON_SELECT_PATH)}
                >
                  キャンセル
                </Button>
              )
            }
          />
        </div>
      )}
    </PageLayout>
  );
}
