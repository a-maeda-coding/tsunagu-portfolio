"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { fetchPersons } from "@/features/persons/api";
import {
  usePersonSelection,
  useSelectedPerson,
} from "@/features/persons/components/SelectedPersonProvider";
import {
  HOME_PATH,
  PERSON_NEW_PATH,
  PERSON_SELECT_PATH,
} from "@/features/persons/paths";
import { readLastSelectedPersonId } from "@/features/persons/last-selected-person";
import { resolveEntry } from "@/features/persons/resolve-entry";
import { ApiError } from "@/lib/api-client";
import type { PlanState } from "@/types/api/payments";
import type { PersonSummary } from "@/types/api/persons";

import { createPurchase, fetchPlan, reconcilePurchase } from "../api";
import { redirectToCheckout } from "../checkout";
import { formatPlanExpiry } from "../format";
import { usePlanNavigation } from "./PlanNavigationProvider";

type PlanScreenState =
  | { type: "loading" }
  | { type: "error"; userId: string; persons: PersonSummary[] | null }
  | {
      type: "ready";
      userId: string;
      persons: PersonSummary[];
      planState: PlanState;
      notice: "updated" | null;
    };

type PlanView =
  "family" | "free" | "checking" | "retry-creation" | "incomplete" | "error";

function shouldReconcileOnEntry(planState: PlanState): boolean {
  return (
    planState.purchase_id !== null &&
    (planState.purchase_status === "creating" ||
      planState.purchase_status === "open" ||
      planState.purchase_status === "pending" ||
      planState.purchase_status === "review_required")
  );
}

function resolvePlanView(planState: PlanState): PlanView {
  if (planState.plan === "family") {
    return "family";
  }
  if (planState.purchase_status === "review_required") {
    return "error";
  }
  if (planState.purchase_action === "retry_creation") {
    return "retry-creation";
  }
  if (
    planState.purchase_status === "creating" ||
    planState.purchase_status === "pending" ||
    planState.purchase_action === "recheck"
  ) {
    return "checking";
  }
  if (
    planState.purchase_status === "open" ||
    planState.purchase_status === "expired" ||
    planState.purchase_status === "failed" ||
    planState.purchase_action === "resume"
  ) {
    return "incomplete";
  }
  return "free";
}

export function PlanScreen() {
  const { replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const userId = user?.uid ?? null;
  const selectedPersonId = useSelectedPerson();
  const { selectPerson, clearSelectedPerson } = usePersonSelection();
  const { entry: storedEntry, clearEntry } = usePlanNavigation();
  const [capturedEntry, setCapturedEntry] = useState({
    userId,
    entry: storedEntry,
  });
  const entry = capturedEntry.userId === userId ? capturedEntry.entry : null;
  const [state, setState] = useState<PlanScreenState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [submittingUserId, setSubmittingUserId] = useState<string | null>(null);
  const isSubmitting =
    userId !== null && submittingUserId !== null && userId === submittingUserId;

  const visibleState: PlanScreenState =
    state.type !== "loading" && state.userId === userId
      ? state
      : { type: "loading" };

  // 入口はこの表示だけで使用する。Context側は表示開始時に消費し、
  // ブラウザの戻る・進むで古い入口が再利用されないようにする
  useEffect(() => {
    clearEntry();
  }, [clearEntry]);

  // Checkoutからブラウザの「戻る」でbfcache復元された場合は、移動前の
  // 送信中stateと購入前入口を再利用せず、Backendの最新状態を取得し直す。
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (!event.persisted) {
        return;
      }
      setCapturedEntry({ userId, entry: null });
      setSubmittingUserId(null);
      setState({ type: "loading" });
      setAttempt((current) => current + 1);
    }

    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [userId]);

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    if (status !== "signedIn" || userId === null) {
      return;
    }

    let cancelled = false;

    async function load(currentUserId: string) {
      let persons: PersonSummary[] | null = null;
      try {
        const token = await getIdToken();
        persons = await fetchPersons(token);

        if (cancelled) {
          return;
        }
        if (persons.length === 0) {
          clearEntry();
          replace(PERSON_NEW_PATH);
          return;
        }

        let planState = await fetchPlan(token);
        if (shouldReconcileOnEntry(planState)) {
          planState = await reconcilePurchase(token, planState.purchase_id!);
        }

        if (!cancelled) {
          setState({
            type: "ready",
            userId: currentUserId,
            persons,
            planState,
            notice: null,
          });
        }
      } catch {
        if (!cancelled) {
          setState({
            type: "error",
            userId: currentUserId,
            persons,
          });
        }
      }
    }

    void load(userId);

    return () => {
      cancelled = true;
    };
  }, [status, userId, getIdToken, clearEntry, replace, attempt]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  async function handleReconcile(planState: PlanState) {
    const requestUserId = userId;
    if (
      requestUserId === null ||
      planState.purchase_id === null ||
      isSubmitting
    ) {
      return;
    }

    setSubmittingUserId(requestUserId);
    setState((current) =>
      current.type === "ready" && current.userId === requestUserId
        ? { ...current, notice: null }
        : current,
    );
    try {
      const token = await getIdToken();
      const nextPlanState = await reconcilePurchase(
        token,
        planState.purchase_id,
      );
      setState((current) =>
        current.type === "ready" && current.userId === requestUserId
          ? { ...current, planState: nextPlanState, notice: null }
          : current,
      );
    } catch {
      setState((current) =>
        current.type === "ready" && current.userId === requestUserId
          ? {
              type: "error",
              userId: current.userId,
              persons: current.persons,
            }
          : current,
      );
    } finally {
      setSubmittingUserId((current) =>
        current === requestUserId ? null : current,
      );
    }
  }

  async function refreshAfterPurchaseConflict(requestUserId: string) {
    try {
      const token = await getIdToken();
      const nextPlanState = await fetchPlan(token);
      setState((current) =>
        current.type === "ready" && current.userId === requestUserId
          ? { ...current, planState: nextPlanState, notice: "updated" }
          : current,
      );
    } catch {
      setState((current) =>
        current.type === "ready" && current.userId === requestUserId
          ? {
              type: "error",
              userId: current.userId,
              persons: current.persons,
            }
          : current,
      );
    }
  }

  async function handlePurchase(planState: PlanState) {
    const requestUserId = userId;
    if (requestUserId === null || isSubmitting) {
      return;
    }
    if (
      planState.purchase_action === "retry_creation" &&
      planState.purchase_id === null
    ) {
      setState((current) =>
        current.type === "ready" && current.userId === requestUserId
          ? {
              type: "error",
              userId: current.userId,
              persons: current.persons,
            }
          : current,
      );
      return;
    }

    setSubmittingUserId(requestUserId);
    setState((current) =>
      current.type === "ready" && current.userId === requestUserId
        ? { ...current, notice: null }
        : current,
    );
    let checkoutNavigationStarted = false;
    try {
      const token = await getIdToken();
      const checkout = await createPurchase(
        token,
        planState.purchase_action === "retry_creation"
          ? (planState.purchase_id ?? undefined)
          : undefined,
      );
      redirectToCheckout(checkout.checkout_url);
      checkoutNavigationStarted = true;
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "PERSON_REGISTRATION_REQUIRED"
      ) {
        clearEntry();
        replace(PERSON_NEW_PATH);
        return;
      }
      if (
        error instanceof ApiError &&
        [
          "FAMILY_PLAN_ACTIVE",
          "PURCHASE_PENDING",
          "PLAN_STATE_CHANGED",
        ].includes(error.code)
      ) {
        await refreshAfterPurchaseConflict(requestUserId);
        return;
      }
      setState((current) =>
        current.type === "ready" && current.userId === requestUserId
          ? {
              type: "error",
              userId: current.userId,
              persons: current.persons,
            }
          : current,
      );
    } finally {
      if (!checkoutNavigationStarted) {
        setSubmittingUserId((current) =>
          current === requestUserId ? null : current,
        );
      }
    }
  }

  function leaveWithCommonDestination(persons: PersonSummary[]) {
    const destination = resolveCommonDestination(persons, selectedPersonId);

    if (destination.destination === "home") {
      selectPerson(destination.personId);
      replace(HOME_PATH);
      return;
    }

    if (destination.destination === "select") {
      clearSelectedPerson();
      replace(PERSON_SELECT_PATH);
      return;
    }

    clearSelectedPerson();
    replace(PERSON_NEW_PATH);
  }

  function handleLeave(persons: PersonSummary[], useEntry: boolean) {
    const savedEntry = useEntry ? entry : null;
    clearEntry();

    if (savedEntry?.source === "person-home" || savedEntry?.source === "menu") {
      if (persons.some((person) => person.id === savedEntry.personId)) {
        selectPerson(savedEntry.personId);
        replace(HOME_PATH);
        return;
      }
    }
    if (savedEntry?.source === "person-select-initial") {
      clearSelectedPerson();
      replace(PERSON_SELECT_PATH);
      return;
    }
    if (savedEntry?.source === "person-select-switch") {
      if (persons.some((person) => person.id === savedEntry.personId)) {
        selectPerson(savedEntry.personId);
        replace(PERSON_SELECT_PATH);
        return;
      }
    }

    leaveWithCommonDestination(persons);
  }

  const readyView =
    visibleState.type === "ready"
      ? resolvePlanView(visibleState.planState)
      : null;
  const canUseEntry = readyView === "free" && entry !== null;

  return (
    <PageLayout className="max-w-3xl">
      <div className="flex flex-1 flex-col gap-6">
        <h1 className="text-2xl font-semibold">プラン画面</h1>

        <hr className="border-border" />

        {visibleState.type === "loading" && (
          <LoadingState message="利用状況を確認しています..." />
        )}

        {visibleState.type === "error" && (
          <div className="flex flex-col gap-4 sm:items-start">
            <ErrorState
              title="通信エラー"
              message="利用状況を確認できませんでした。もう一度確認してください。"
            />
            <Button onClick={handleRetry}>再確認する</Button>
            {visibleState.persons !== null && (
              <SecondaryButton
                onClick={() => handleLeave(visibleState.persons!, false)}
              >
                {getCommonLeaveLabel(visibleState.persons, selectedPersonId)}
              </SecondaryButton>
            )}
          </div>
        )}

        {visibleState.type === "ready" && readyView !== null && (
          <>
            <PlanDetails planState={visibleState.planState} view={readyView} />

            {visibleState.notice === "updated" && (
              <div
                role="status"
                className="rounded-lg border border-accent-border bg-surface px-4 py-3 [word-break:auto-phrase]"
              >
                利用状況が更新されました。最新の状態をご確認ください。
              </div>
            )}

            <hr className="border-border" />

            {/* 区切り線と、下のボタンの間の空いた場所に、お金・プランのイラスト(飾り) */}
            <IllustrationSpace name="coin" className="py-2" />

            {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
            <div className="mt-auto flex flex-col gap-3 pt-6 pb-10 sm:items-start">
              {readyView === "free" &&
                visibleState.planState.purchase_action === "create" && (
                  <Button
                    onClick={() => void handlePurchase(visibleState.planState)}
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? "購入手続きを準備しています…"
                      : "500円で1年間利用する"}
                  </Button>
                )}

              {readyView === "checking" && (
                <Button
                  onClick={() => void handleReconcile(visibleState.planState)}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "確認しています…" : "状況を確認する"}
                </Button>
              )}

              {readyView === "retry-creation" && (
                <Button
                  onClick={() => void handlePurchase(visibleState.planState)}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "再開しています…" : "購入手続きを再開する"}
                </Button>
              )}

              {readyView === "incomplete" && (
                <Button
                  onClick={() => void handlePurchase(visibleState.planState)}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "確認しています…" : "購入手続きを続ける"}
                </Button>
              )}

              {readyView === "error" && (
                <Button
                  onClick={() => void handleReconcile(visibleState.planState)}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "確認しています…" : "再確認する"}
                </Button>
              )}

              <SecondaryButton
                onClick={() => handleLeave(visibleState.persons, canUseEntry)}
                disabled={isSubmitting}
              >
                {canUseEntry
                  ? "戻る"
                  : getCommonLeaveLabel(visibleState.persons, selectedPersonId)}
              </SecondaryButton>
            </div>
          </>
        )}
      </div>
    </PageLayout>
  );
}

function PlanDetails({
  planState,
  view,
}: {
  planState: PlanState;
  view: PlanView;
}) {
  if (view === "family") {
    return (
      <section className="flex flex-col gap-3" aria-label="現在の利用状況">
        <p className="text-xl font-semibold text-accent">利用可能</p>
        <p>現在：つなぐプラス</p>
        <p>つなぐプラスを利用できます。最大3名まで登録できます。</p>
        <p>
          有効期限：
          {planState.valid_until
            ? formatPlanExpiry(planState.valid_until)
            : "確認できません"}
        </p>
      </section>
    );
  }

  if (view === "checking") {
    return (
      <StatusSection title="確認中">
        お支払い状況を確認しています。
      </StatusSection>
    );
  }

  if (view === "retry-creation") {
    return (
      <section className="flex flex-col gap-2" aria-label="現在の利用状況">
        <p className="text-xl font-semibold">購入手続きを再開できます。</p>
      </section>
    );
  }

  if (view === "incomplete") {
    return (
      <StatusSection title="購入手続きは完了していません">
        お支払いを続ける場合は、下のボタンからお進みください。
      </StatusSection>
    );
  }

  if (view === "error") {
    return (
      <section aria-label="現在の利用状況">
        <ErrorState
          title="通信エラー"
          message="利用状況を確認できませんでした。もう一度確認してください。"
        />
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3" aria-label="現在の利用状況">
      <p className="text-lg font-semibold">現在：無料プラン</p>
      <dl className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <dt className="font-semibold">人数枠</dt>
        <dd>無料プラン：1名／つなぐプラス：最大3名</dd>
        <dt className="font-semibold">料金・更新</dt>
        <dd>年額500円／利用期間1年間／自動更新なし</dd>
      </dl>
      <p>終了後も過去の記録は閲覧可能です。</p>
    </section>
  );
}

function StatusSection({
  title,
  children,
}: {
  title: string;
  children: string;
}) {
  return (
    <section className="flex flex-col gap-2" aria-label="現在の利用状況">
      <p className="text-xl font-semibold">{title}</p>
      <p>{children}</p>
    </section>
  );
}

function SecondaryButton({
  children,
  disabled = false,
  onClick,
}: {
  children: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}

function getCommonLeaveLabel(
  persons: PersonSummary[],
  selectedPersonId: string | null,
): string {
  return resolveCommonDestination(persons, selectedPersonId).destination ===
    "select"
    ? "記録を見る方を選ぶ"
    : "ホームへ戻る";
}

function resolveCommonDestination(
  persons: PersonSummary[],
  selectedPersonId: string | null,
) {
  const selectedPerson = persons.find(
    (person) => person.id === selectedPersonId,
  );
  if (selectedPerson) {
    return { destination: "home" as const, personId: selectedPerson.id };
  }

  return resolveEntry(persons, readLastSelectedPersonId());
}
