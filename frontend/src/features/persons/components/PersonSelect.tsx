"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { fetchPlan } from "@/features/payments/api";
import { usePlanNavigation } from "@/features/payments/components/PlanNavigationProvider";
import type { PersonSummary } from "@/types/api/persons";

import { fetchPersons } from "../api";
import { HOME_PATH, PERSON_NEW_PATH } from "../paths";
import { RELATIONSHIP_LABELS } from "../relationship";
import {
  usePersonSelection,
  useSelectedPerson,
} from "./SelectedPersonProvider";

// 登録できる本人は最大3名。無料時の追加はプラン画面へ案内し、
// 有料時だけ登録画面へ進める。
const MAX_PERSONS = 3;

// userId：どの利用者の結果か。いまの利用者と一致するときだけ表示し、
// ログアウトや利用者の切り替え後に、前の利用者の本人一覧を残さない
type SelectState =
  | { type: "loading" }
  | { type: "error"; userId: string }
  | {
      type: "ready";
      userId: string;
      persons: PersonSummary[];
    };

// UI-018 本人選択(画面設計6.18)。
// 本人が未選択なら「初回選択モード」、選択済みなら「本人切り替えモード」になる
export function PersonSelect() {
  const { push, replace } = useRouter();
  const { status, user, getIdToken, signOut } = useAuth();
  const userId = user?.uid ?? null;
  const selectedPersonId = useSelectedPerson();
  const { selectPerson } = usePersonSelection();
  const { openPlan } = usePlanNavigation();
  const [state, setState] = useState<SelectState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [checkingPlanUserId, setCheckingPlanUserId] = useState<string | null>(
    null,
  );
  const [planErrorUserId, setPlanErrorUserId] = useState<string | null>(null);
  // ログアウトの移動先はトップ(画面設計6.18)。未ログイン時に/loginへ移す処理と競合させない
  const isSigningOut = useRef(false);
  const checkingPlanUserIdRef = useRef<string | null>(null);
  const mountedRef = useRef(false);
  const userIdRef = useRef(userId);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const visibleState: SelectState =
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

        // 本人が0名なら、選ぶ相手がいないため、本人登録へ進める(画面設計6.18 Empty)
        if (persons.length === 0) {
          replace(PERSON_NEW_PATH);
          return;
        }

        setState({
          type: "ready",
          userId: currentUserId,
          persons,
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
    setPlanErrorUserId(null);
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  // 選んだ時点で選択状態を更新し、前回の本人として保存して、その本人のホームへ進む。
  // 現在の本人を選んだ場合も、変更せずホームへ戻る
  function handleSelect(personId: string) {
    selectPerson(personId);
    replace(HOME_PATH);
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

  const isSwitchMode = selectedPersonId !== null;

  async function handleAddPerson() {
    if (
      visibleState.type !== "ready" ||
      checkingPlanUserIdRef.current === visibleState.userId
    ) {
      return;
    }
    const currentUserId = visibleState.userId;
    checkingPlanUserIdRef.current = currentUserId;
    setCheckingPlanUserId(currentUserId);
    setPlanErrorUserId(null);
    try {
      const token = await getIdToken();
      const [latestPlan, latestPersons] = await Promise.all([
        fetchPlan(token),
        fetchPersons(token),
      ]);
      if (!mountedRef.current || userIdRef.current !== currentUserId) {
        return;
      }

      // 表示後に別の画面で登録された場合も、最新一覧で上限を確認する。
      if (latestPersons.length >= MAX_PERSONS) {
        setState({
          type: "ready",
          userId: currentUserId,
          persons: latestPersons,
        });
        return;
      }

      if (latestPlan.plan === "family") {
        if (latestPlan.can_add_person) {
          push(PERSON_NEW_PATH);
          return;
        }
        setState({
          type: "ready",
          userId: currentUserId,
          persons: latestPersons,
        });
        return;
      }
      setState({
        type: "ready",
        userId: currentUserId,
        persons: latestPersons,
      });
      if (isSwitchMode && selectedPersonId !== null) {
        openPlan({
          source: "person-select-switch",
          personId: selectedPersonId,
        });
        return;
      }
      openPlan({ source: "person-select-initial" });
    } catch {
      if (mountedRef.current && userIdRef.current === currentUserId) {
        setPlanErrorUserId(currentUserId);
      }
    } finally {
      if (checkingPlanUserIdRef.current === currentUserId) {
        checkingPlanUserIdRef.current = null;
      }
      if (mountedRef.current && userIdRef.current === currentUserId) {
        setCheckingPlanUserId(null);
      }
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
          <h1 className="text-2xl font-semibold">
            {isSwitchMode
              ? "記録を見る方を切り替える"
              : "記録を見る方を選んでください"}
          </h1>
          <ul className="flex flex-col gap-3">
            {visibleState.persons.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => handleSelect(person.id)}
                  className="flex min-h-14 w-full items-center justify-between rounded-lg border border-border bg-surface px-4 py-3 text-left transition-colors hover:border-accent-border"
                >
                  <span>
                    <span className="text-lg font-bold">
                      {person.display_name}
                    </span>
                    <span className="ml-2 text-sm text-muted">
                      {RELATIONSHIP_LABELS[person.relationship]}
                    </span>
                  </span>
                  {person.id === selectedPersonId && (
                    <span className="text-sm font-medium text-accent">
                      選択中
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {/* 人を選ぶ画面なので、ふたりの人のイラスト(飾り)を置く */}
          <IllustrationSpace name="people" />
          {/* 主な操作は、上の一覧から本人を選ぶこと。下の操作は、すべて補助の見た目にする */}
          <div className="mt-auto flex flex-col gap-3 pt-6 pb-10 sm:items-start">
            {visibleState.persons.length < MAX_PERSONS && (
              <Button
                variant="secondary"
                onClick={() => void handleAddPerson()}
                disabled={checkingPlanUserId === visibleState.userId}
              >
                {checkingPlanUserId === visibleState.userId
                  ? "利用状況を確認しています…"
                  : "新しい方を登録する"}
              </Button>
            )}
            {visibleState.persons.length < MAX_PERSONS &&
              planErrorUserId === visibleState.userId && (
                <ErrorState
                  title="利用状況を確認できませんでした"
                  message="通信環境を確認して、もう一度お試しください。"
                />
              )}
            {isSwitchMode ? (
              <Button variant="secondary" onClick={() => push(HOME_PATH)}>
                戻る
              </Button>
            ) : (
              <Button variant="secondary" onClick={handleLogout}>
                ログアウト
              </Button>
            )}
          </div>
        </div>
      )}
    </PageLayout>
  );
}
