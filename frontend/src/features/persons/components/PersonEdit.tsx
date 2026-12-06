"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { ApiError } from "@/lib/api-client";
import type { PersonDetail } from "@/types/api/persons";

import { fetchPerson, updatePerson } from "../api";
import { HOME_PATH } from "../paths";
import {
  PersonProfileForm,
  type PersonProfileValues,
} from "./PersonProfileForm";
import { useSelectedPerson } from "./SelectedPersonProvider";

// key：どの利用者のどの本人についての結果か(「利用者ID:本人ID」)。
// いまの利用者・本人と一致するときだけ表示し、前の本人の情報を残さない
type EditState =
  | { type: "loading" }
  | { type: "error"; key: string }
  | { type: "ready"; key: string; person: PersonDetail };

function getUpdateErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 422) {
    return "入力内容を確認してください。";
  }
  return "保存できませんでした。入力内容は残っています。時間をおいて、もう一度お試しください。";
}

// UI-004 本人プロフィール編集(画面設計6.4。編集モード)。
// 編集する本人は、現在選択中の本人。入口のメニュー(UI-019)は#66で接続する
export function PersonEdit() {
  const { push, replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const userId = user?.uid ?? null;
  const selectedPersonId = useSelectedPerson();
  const [state, setState] = useState<EditState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const viewKey =
    userId !== null && selectedPersonId !== null
      ? `${userId}:${selectedPersonId}`
      : null;
  // 取得済みの結果が、いまの利用者・本人のものでなければ、読み込み中として扱う
  const visibleState: EditState =
    state.type !== "loading" && state.key === viewKey
      ? state
      : { type: "loading" };

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    if (status !== "signedIn" || userId === null) {
      return;
    }
    // 再読み込みなどで選択が失われている場合は、入口で本人を復元し直す(画面設計6.3)
    if (selectedPersonId === null) {
      replace("/persons");
      return;
    }

    let cancelled = false;
    const key = `${userId}:${selectedPersonId}`;

    async function run(personId: string) {
      try {
        const token = await getIdToken();
        const person = await fetchPerson(token, personId);
        if (!cancelled) {
          setState({ type: "ready", key, person });
        }
      } catch {
        if (!cancelled) {
          setState({ type: "error", key });
        }
      }
    }

    void run(selectedPersonId);

    return () => {
      cancelled = true;
    };
  }, [status, userId, getIdToken, selectedPersonId, replace, attempt]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  // 更新に成功したら、編集した本人のホームへ戻る。
  // 失敗したときは、入力内容を保持したまま、エラーを案内する
  async function handleSubmit(values: PersonProfileValues) {
    if (selectedPersonId === null) {
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const token = await getIdToken();
      await updatePerson(token, selectedPersonId, {
        display_name: values.displayName,
        relationship: values.relationship,
      });
      replace(HOME_PATH);
    } catch (error) {
      setSubmitError(getUpdateErrorMessage(error));
      setIsSubmitting(false);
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
          <div className="flex flex-col gap-3 sm:items-start">
            <Button onClick={handleRetry}>もう一度試す</Button>
            <Button variant="secondary" onClick={() => push(HOME_PATH)}>
              ホームへ戻る
            </Button>
          </div>
        </div>
      )}
      {visibleState.type === "ready" && (
        <div className="flex flex-1 flex-col gap-6">
          <h1 className="text-2xl font-semibold">
            お話しする方のプロフィール編集
          </h1>
          <p className="text-muted">
            登録した方の呼び名と、あなたとの関係を変更できます。
          </p>
          <PersonProfileForm
            key={visibleState.key}
            initialValues={{
              displayName: visibleState.person.display_name,
              relationship: visibleState.person.relationship,
            }}
            submitLabel="変更を保存する"
            submittingLabel="保存しています…"
            isSubmitting={isSubmitting}
            errorMessage={submitError}
            onSubmit={handleSubmit}
            secondaryAction={
              <Button
                type="button"
                variant="secondary"
                onClick={() => push(HOME_PATH)}
              >
                変更せず戻る
              </Button>
            }
          />
        </div>
      )}
    </PageLayout>
  );
}
