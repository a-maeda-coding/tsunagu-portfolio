"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { HeaderAction } from "@/components/layout/HeaderAction";
import { MenuDrawer } from "@/components/layout/MenuDrawer";
import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { PROPOSAL_PATH } from "@/features/conversation-proposal";
import { RecentPersonWords } from "@/features/conversation-records/components/RecentPersonWords";
import {
  discardConversationSession,
  fetchConversationSessionSummary,
} from "@/features/conversation-session/api";
import {
  CONVERSATION_CONFIRMATION_PATH,
  CONVERSATION_REFLECTION_PATH,
  CONVERSATION_REVIEW_PATH,
} from "@/features/conversation-session/paths";
import { fetchPlan, selectFreePerson } from "@/features/payments/api";
import { FreePersonSelectionDialog } from "@/features/payments/components/FreePersonSelectionDialog";
import { usePlanNavigation } from "@/features/payments/components/PlanNavigationProvider";
import { fetchPersons } from "@/features/persons/api";
import type {
  ConversationSessionSummary,
  ConversationStage,
  RecordingAccess,
} from "@/types/api/conversation-sessions";
import type { PlanState } from "@/types/api/payments";
import type { PersonDetail } from "@/types/api/persons";
import type { PersonSummary } from "@/types/api/persons";
import { ApiError } from "@/lib/api-client";

import { fetchPerson } from "../api";
import {
  CONVERSATION_THEME_PATH,
  PERSON_EDIT_PATH,
  PERSON_SELECT_PATH,
} from "../paths";
import { useSelectedPerson } from "./SelectedPersonProvider";

// key：どの利用者のどの本人についての結果か(「利用者ID:本人ID」)。
// いまの利用者・本人と一致するときだけ表示し、前の本人の情報を残さない
type HomeState =
  | { type: "loading" }
  | { type: "error"; key: string }
  | {
      type: "ready";
      key: string;
      person: PersonDetail;
      sessionSummary: ConversationSessionSummary;
    };

type SelectionDialogState = {
  persons: PersonSummary[];
  planState: PlanState;
  action: ConversationAction;
} | null;

type ConversationAction = "start" | "resume";

type AccessIssue = {
  key: string;
  kind: "restricted" | "unknown";
  action: ConversationAction;
} | null;

function recordingAccessFromPlanState(
  planState: PlanState,
  personId: string,
): RecordingAccess {
  if (planState.plan === "family" || planState.free_person_id === personId) {
    return "allowed";
  }
  if (planState.free_person_id === null) {
    return "select_free_person";
  }
  return "family_plan_required";
}

// 会話の進行段階ごとの再開先(UI-011〜UI-014)。
const RESUME_PATHS: Record<ConversationStage, string> = {
  proposal: PROPOSAL_PATH,
  reflection: CONVERSATION_REFLECTION_PATH,
  review: CONVERSATION_REVIEW_PATH, // #71：UI-013
  confirmation: CONVERSATION_CONFIRMATION_PATH, // #72：UI-014
};

// UI-005 本人ホーム(画面設計6.5)。
// 「前回の続き」は、実装済みのproposal・reflection・review・confirmation段階を接続する。
// 最近の「大切なことば」は、記録の取得に失敗してもホームの操作を止めないよう、
// 独立した部品(RecentPersonWords)として表示する
export function PersonHome() {
  const { push, replace } = useRouter();
  const { status, user, getIdToken, signOut } = useAuth();

  const userId = user?.uid ?? null;
  const selectedPersonId = useSelectedPerson();
  const { openPlan } = usePlanNavigation();

  const [state, setState] = useState<HomeState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [selectionDialog, setSelectionDialog] =
    useState<SelectionDialogState>(null);
  const [accessIssue, setAccessIssue] = useState<AccessIssue>(null);
  const [isCheckingAccess, setIsCheckingAccess] = useState(false);

  // ログアウト時にsignedOutの監視処理と競合して
  // /loginへ移動しないようにする
  const isSigningOut = useRef(false);
  const [discardTarget, setDiscardTarget] = useState<{
    key: string;
    sessionId: string;
  } | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [discardErrorKey, setDiscardErrorKey] = useState<string | null>(null);
  const discardingRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const viewKey =
    userId !== null && selectedPersonId !== null
      ? `${userId}:${selectedPersonId}`
      : null;
  const viewKeyRef = useRef(viewKey);
  useEffect(() => {
    viewKeyRef.current = viewKey;
  }, [viewKey]);
  // 取得済みの結果が、いまの利用者・本人のものでなければ、読み込み中として扱う
  const visibleState: HomeState =
    state.type !== "loading" && state.key === viewKey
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

    // 再読み込みなどで選択が失われている場合は、
    // 入口で本人を復元し直す(画面設計6.3)
    if (selectedPersonId === null) {
      replace("/persons");
      return;
    }

    let cancelled = false;
    const key = `${userId}:${selectedPersonId}`;

    async function run(personId: string) {
      try {
        const token = await getIdToken();

        const [person, sessionSummary] = await Promise.all([
          fetchPerson(token, personId),
          fetchConversationSessionSummary(token, personId),
        ]);

        if (!cancelled) {
          setState({
            type: "ready",
            key,
            person,
            sessionSummary,
          });
        }
      } catch {
        if (!cancelled) {
          setState({
            type: "error",
            key,
          });
        }
      }
    }

    void run(selectedPersonId);

    return () => {
      cancelled = true;
    };
  }, [status, userId, getIdToken, selectedPersonId, replace, attempt]);

  function handleRetry() {
    setDiscardErrorKey(null);
    setAccessIssue(null);
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  function applyRecordingAccess(key: string, recordingAccess: RecordingAccess) {
    setState((current) =>
      current.type === "ready" && current.key === key
        ? {
            ...current,
            sessionSummary: {
              ...current.sessionSummary,
              recording_access: recordingAccess,
            },
          }
        : current,
    );
  }

  // 本人が1名だけなら、開始・再開の操作をきっかけにその本人を無料対象として確定する。
  // 複数名ならFreePersonSelectionDialogで利用者の選択を求める。
  // どちらも表示・確定の直前に最新planStateを取得して条件を再判定する。
  async function prepareFreePersonSelection(
    token: string,
    key: string,
    personId: string,
    action: ConversationAction,
  ): Promise<RecordingAccess | null> {
    const [initialPersons, planState] = await Promise.all([
      fetchPersons(token),
      fetchPlan(token),
    ]);
    let persons = initialPersons;
    if (!mountedRef.current || viewKeyRef.current !== key) {
      return null;
    }

    let recordingAccess = recordingAccessFromPlanState(planState, personId);
    applyRecordingAccess(key, recordingAccess);
    if (recordingAccess === "select_free_person") {
      if (persons.length !== planState.person_count) {
        persons = await fetchPersons(token);
        if (!mountedRef.current || viewKeyRef.current !== key) {
          return null;
        }
      }
      const onlyPerson = persons.length === 1 ? persons[0] : null;
      if (planState.person_count === 1 && onlyPerson?.id === personId) {
        let latestPlanState: PlanState;
        let latestPersons: PersonSummary[] | null = null;
        try {
          latestPlanState = await selectFreePerson(token, {
            person_id: personId,
            selection_epoch: planState.selection_epoch,
            only_if_sole_person: true,
          });
        } catch {
          // 確定応答を受信できなかった場合も成功・失敗を決めつけず、
          // GETで現在の保存状態を確認する。
          latestPlanState = await fetchPlan(token);
          if (
            recordingAccessFromPlanState(latestPlanState, personId) ===
              "select_free_person" &&
            latestPlanState.person_count > 1
          ) {
            latestPersons = await fetchPersons(token);
          }
        }
        if (!mountedRef.current || viewKeyRef.current !== key) {
          return null;
        }

        recordingAccess = recordingAccessFromPlanState(
          latestPlanState,
          personId,
        );
        applyRecordingAccess(key, recordingAccess);
        if (recordingAccess === "allowed") {
          setSelectionDialog(null);
          setAccessIssue(null);
          return recordingAccess;
        }
        if (recordingAccess === "family_plan_required") {
          setSelectionDialog(null);
          setAccessIssue({ key, kind: "restricted", action });
          return recordingAccess;
        }
        if (latestPersons !== null) {
          setAccessIssue(null);
          setSelectionDialog({
            persons: latestPersons,
            planState: latestPlanState,
            action,
          });
          return recordingAccess;
        }

        // 1名の確定に失敗し、GETでも未確定だった場合は会話へ進めない。
        // 次の明示操作で再確認できるよう共通の通信エラーとして扱う。
        throw new Error("free person selection remains unresolved");
      }
      setAccessIssue(null);
      setSelectionDialog({ persons, planState, action });
    } else if (recordingAccess === "family_plan_required") {
      setAccessIssue({ key, kind: "restricted", action });
    } else {
      setAccessIssue(null);
    }
    return recordingAccess;
  }

  async function getLatestSessionSummaryForAction(
    action: ConversationAction,
  ): Promise<ConversationSessionSummary | null> {
    if (visibleState.type !== "ready" || isCheckingAccess) {
      return null;
    }

    const key = visibleState.key;
    const personId = visibleState.person.id;
    setIsCheckingAccess(true);
    setAccessIssue(null);
    try {
      const token = await getIdToken();
      const latestSummary = await fetchConversationSessionSummary(
        token,
        personId,
      );
      if (!mountedRef.current || viewKeyRef.current !== key) {
        return null;
      }

      setState((current) =>
        current.type === "ready" && current.key === key
          ? { ...current, sessionSummary: latestSummary }
          : current,
      );

      if (latestSummary.recording_access === "allowed") {
        return latestSummary;
      }
      if (latestSummary.recording_access === "family_plan_required") {
        setAccessIssue({ key, kind: "restricted", action });
        return null;
      }

      const recordingAccess = await prepareFreePersonSelection(
        token,
        key,
        personId,
        action,
      );
      return recordingAccess === "allowed"
        ? { ...latestSummary, recording_access: "allowed" }
        : null;
    } catch {
      if (mountedRef.current && viewKeyRef.current === key) {
        setAccessIssue({ key, kind: "unknown", action });
      }
    } finally {
      if (mountedRef.current) {
        setIsCheckingAccess(false);
      }
    }
    return null;
  }

  async function handleStartConversation() {
    if (visibleState.type !== "ready") {
      return;
    }
    const key = visibleState.key;
    const latestSummary = await getLatestSessionSummaryForAction("start");
    if (
      latestSummary === null ||
      !mountedRef.current ||
      viewKeyRef.current !== key
    ) {
      return;
    }
    if (!latestSummary.has_session) {
      push(CONVERSATION_THEME_PATH);
      return;
    }
    if (latestSummary.session_id === null) {
      setDiscardErrorKey(key);
      return;
    }
    setDiscardErrorKey(null);
    setDiscardTarget({
      key,
      sessionId: latestSummary.session_id,
    });
  }

  async function handleResumeConversation() {
    if (visibleState.type !== "ready") {
      return;
    }
    const key = visibleState.key;
    const latestSummary = await getLatestSessionSummaryForAction("resume");
    if (
      latestSummary === null ||
      !mountedRef.current ||
      viewKeyRef.current !== key
    ) {
      return;
    }
    const stage = latestSummary.current_stage;
    if (stage !== null) {
      push(RESUME_PATHS[stage]);
    }
  }

  async function handleConfirmDiscard() {
    const target = discardTarget;
    if (
      target === null ||
      discardingRef.current ||
      viewKeyRef.current !== target.key ||
      visibleState.type !== "ready" ||
      visibleState.sessionSummary.session_id !== target.sessionId
    ) {
      return;
    }

    discardingRef.current = true;
    setIsDiscarding(true);
    try {
      const token = await getIdToken();
      if (!mountedRef.current || viewKeyRef.current !== target.key) {
        if (mountedRef.current) {
          setDiscardTarget(null);
        }
        return;
      }
      await discardConversationSession(token, target.sessionId);
      if (mountedRef.current) {
        setDiscardTarget(null);
      }
      if (mountedRef.current && viewKeyRef.current === target.key) {
        setState((current) =>
          current.type === "ready" &&
          current.key === target.key &&
          current.sessionSummary.session_id === target.sessionId
            ? {
                ...current,
                sessionSummary: {
                  ...current.sessionSummary,
                  has_session: false,
                  session_id: null,
                  current_stage: null,
                  updated_at: null,
                },
              }
            : current,
        );
        push(CONVERSATION_THEME_PATH);
      }
    } catch (error) {
      if (mountedRef.current) {
        setDiscardTarget(null);
      }
      if (mountedRef.current && viewKeyRef.current === target.key) {
        if (
          error instanceof ApiError &&
          (error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
            error.code === "FAMILY_PLAN_REQUIRED")
        ) {
          const recordingAccess =
            error.code === "FREE_PERSON_SELECTION_REQUIRED"
              ? "select_free_person"
              : "family_plan_required";
          applyRecordingAccess(target.key, recordingAccess);
          if (recordingAccess === "family_plan_required") {
            setAccessIssue({
              key: target.key,
              kind: "restricted",
              action: "start",
            });
          } else {
            try {
              const token = await getIdToken();
              const latestAccess = await prepareFreePersonSelection(
                token,
                target.key,
                visibleState.person.id,
                "start",
              );
              if (
                latestAccess === "allowed" &&
                mountedRef.current &&
                viewKeyRef.current === target.key
              ) {
                setAccessIssue({
                  key: target.key,
                  kind: "unknown",
                  action: "start",
                });
              }
            } catch {
              if (mountedRef.current && viewKeyRef.current === target.key) {
                setAccessIssue({
                  key: target.key,
                  kind: "unknown",
                  action: "start",
                });
              }
            }
          }
        } else {
          setDiscardErrorKey(target.key);
        }
      }
    } finally {
      discardingRef.current = false;
      if (mountedRef.current) {
        setIsDiscarding(false);
      }
    }
  }

  // 本人選択(UI-018)の切り替えモードへ。
  // 選択中の本人は変えずに進む
  function handleSwitchPerson() {
    push(PERSON_SELECT_PATH);
  }

  function handleAbout() {
    push("/about");
  }

  function handleEditProfile() {
    push(PERSON_EDIT_PATH);
  }

  function handleSwitchPersonFromMenu() {
    push(PERSON_SELECT_PATH);
  }

  function handlePlan() {
    if (selectedPersonId === null) {
      return;
    }
    openPlan({ source: "menu", personId: selectedPersonId });
  }

  function handlePlanFromAccess() {
    if (selectedPersonId === null) {
      return;
    }
    setAccessIssue(null);
    openPlan({ source: "person-home", personId: selectedPersonId });
  }

  function handlePlanStateChange(planState: PlanState) {
    if (visibleState.type !== "ready") {
      return;
    }
    const recordingAccess = recordingAccessFromPlanState(
      planState,
      visibleState.person.id,
    );
    applyRecordingAccess(visibleState.key, recordingAccess);
    if (
      recordingAccess === "family_plan_required" &&
      selectionDialog !== null
    ) {
      setAccessIssue({
        key: visibleState.key,
        kind: "restricted",
        action: selectionDialog.action,
      });
    } else {
      setAccessIssue(null);
    }
    setSelectionDialog((current) =>
      current === null ? null : { ...current, planState },
    );
  }

  async function handleLogout() {
    setIsMenuOpen(false);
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

          <div className="flex flex-col gap-3 sm:items-start">
            <Button onClick={handleRetry}>もう一度試す</Button>

            <Button variant="secondary" onClick={handleSwitchPerson}>
              本人を選び直す
            </Button>
          </div>
        </div>
      )}

      {visibleState.type === "ready" && (
        <div className="flex flex-col gap-8">
          <h1 className="text-2xl font-semibold">
            {visibleState.person.display_name}
          </h1>

          {/* メニューは、ヘッダーの「つなぐ」と同じ行の右端に表示する。
              「☰」は飾り。ボタンの名前は「メニュー」のまま、支援技術には読ませない */}
          <HeaderAction>
            <Button size="compact" onClick={() => setIsMenuOpen(true)}>
              <span aria-hidden="true" className="mr-2">
                ☰
              </span>
              メニュー
            </Button>
          </HeaderAction>

          <RecentPersonWords personId={visibleState.person.id} />

          {visibleState.sessionSummary.has_session && (
            <section className="flex flex-col gap-3 sm:items-start">
              <h2 className="text-xl font-bold">前回の続き</h2>

              <p className="text-sm text-muted">途中の会話があります。</p>
              {visibleState.sessionSummary.current_stage !== null ? (
                <Button
                  onClick={() => void handleResumeConversation()}
                  disabled={isCheckingAccess}
                >
                  続きから再開する
                </Button>
              ) : (
                <Button disabled>続きから再開する(準備中)</Button>
              )}
            </section>
          )}

          <section className="flex flex-col gap-3 sm:items-start">
            {visibleState.sessionSummary.has_session ? (
              // 途中の会話があるときの主な操作は「続きから再開する」。
              // 新しく始める操作は、途中の会話を破棄するため、補助の見た目にする
              <Button
                variant="secondary"
                onClick={() => void handleStartConversation()}
                disabled={
                  isCheckingAccess ||
                  discardTarget?.key === visibleState.key ||
                  discardErrorKey === visibleState.key
                }
              >
                新しい会話を始める
              </Button>
            ) : (
              <Button
                onClick={() => void handleStartConversation()}
                disabled={isCheckingAccess}
              >
                新しい会話を始める
              </Button>
            )}
            {discardErrorKey === visibleState.key &&
              visibleState.sessionSummary.has_session && (
                <div className="flex flex-col gap-3 sm:items-start">
                  <ErrorState
                    title="途中の会話の状態を確認できませんでした"
                    message="新しい会話はまだ始めていません。状態を確認してから、もう一度お試しください。"
                  />
                  <Button onClick={handleRetry}>状態を確認する</Button>
                </div>
              )}
            {accessIssue?.key === visibleState.key && (
              <div className="flex flex-col gap-3 sm:items-start">
                <ErrorState
                  title={
                    accessIssue.kind === "restricted"
                      ? "この方の会話は現在保存できません"
                      : "利用状況を確認できませんでした"
                  }
                  message={
                    accessIssue.kind === "restricted"
                      ? "保存済みの記録は引き続き確認できます。会話を始める・再開するには、プランをご確認ください。"
                      : "通信環境を確認して、もう一度お試しください。"
                  }
                />
                {accessIssue.kind === "restricted" ? (
                  <Button onClick={handlePlanFromAccess}>
                    プランを確認する
                  </Button>
                ) : (
                  <Button
                    onClick={() =>
                      void (accessIssue.action === "start"
                        ? handleStartConversation()
                        : handleResumeConversation())
                    }
                  >
                    もう一度試す
                  </Button>
                )}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3 sm:items-start">
            <Button
              variant="secondary"
              onClick={handleSwitchPerson}
              disabled={discardTarget?.key === visibleState.key}
            >
              記録を見る方を切り替える
            </Button>
          </section>
          <ConfirmDialog
            open={
              discardTarget?.key === visibleState.key &&
              discardTarget.sessionId === visibleState.sessionSummary.session_id
            }
            title="途中の会話を破棄しますか？"
            message="保存前の振り返りや修正中の内容も削除されます。破棄すると元に戻せません。"
            confirmLabel={
              isDiscarding ? "破棄しています…" : "破棄して新しく始める"
            }
            busy={isDiscarding}
            onConfirm={() => void handleConfirmDiscard()}
            onCancel={() => setDiscardTarget(null)}
          />
        </div>
      )}

      <MenuDrawer
        open={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        onAbout={handleAbout}
        onEditProfile={handleEditProfile}
        onSwitchPerson={handleSwitchPersonFromMenu}
        onPlan={handlePlan}
        onLogout={handleLogout}
      />
      {selectionDialog !== null && (
        <FreePersonSelectionDialog
          open
          persons={selectionDialog.persons}
          planState={selectionDialog.planState}
          onClose={() => setSelectionDialog(null)}
          onPlanStateChange={handlePlanStateChange}
        />
      )}
    </PageLayout>
  );
}
