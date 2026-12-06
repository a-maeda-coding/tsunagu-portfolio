"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";

import { fetchPersons } from "../api";
import { parseEntryReturnPath } from "../entry-return";
import { readLastSelectedPersonId } from "../last-selected-person";
import { HOME_PATH, PERSON_NEW_PATH, PERSON_SELECT_PATH } from "../paths";
import { resolveEntry } from "../resolve-entry";
import { usePersonSelection } from "./SelectedPersonProvider";

// loading：確認中／error：取得に失敗
type EntryState = "loading" | "error";

// ログイン後の入口。GET /personsの結果と前回選択した本人を照合して、行き先へ振り分ける
// (画面設計6.3)
export function PersonEntry() {
  // routerオブジェクト全体ではなくreplaceだけを使い、依存の変化で取得が繰り返されないようにする
  const { replace } = useRouter();
  const { status, getIdToken } = useAuth();
  const { selectPerson } = usePersonSelection();
  const [state, setState] = useState<EntryState>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    if (status !== "signedIn") {
      return;
    }

    let cancelled = false;

    async function run() {
      try {
        const token = await getIdToken();
        const persons = await fetchPersons(token);
        if (cancelled) {
          return;
        }

        const entry = resolveEntry(persons, readLastSelectedPersonId());
        if (entry.destination === "home") {
          selectPerson(entry.personId);
          // 再読み込みで選択が失われた画面から来た場合は、本人を復元したあと、
          // 許可した戻り先(記録一覧)へ戻す。なければ本人ホームへ進む
          replace(parseEntryReturnPath(window.location.search) ?? HOME_PATH);
          return;
        }

        replace(
          entry.destination === "select" ? PERSON_SELECT_PATH : PERSON_NEW_PATH,
        );
      } catch {
        if (!cancelled) {
          setState("error");
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [status, getIdToken, selectPerson, replace, attempt]);

  function handleRetry() {
    setState("loading");
    setAttempt((current) => current + 1);
  }

  return (
    <PageLayout>
      {state === "loading" && <LoadingState />}
      {state === "error" && (
        <div className="flex flex-col gap-4 sm:items-start">
          <ErrorState
            title="本人の情報を取得できませんでした"
            message="通信環境を確認して、もう一度お試しください。"
          />
          <Button onClick={handleRetry}>もう一度試す</Button>
        </div>
      )}
    </PageLayout>
  );
}
