"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AccentCard, AccentSection } from "@/components/ui/AccentCard";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageLayout } from "@/components/layout/PageLayout";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { setPendingReflection } from "@/features/conversation-session";
import {
  fetchConversationSession,
  fetchConversationSessionSummary,
  updateConversationSessionStage,
} from "@/features/conversation-session/api";
import { HOME_PATH } from "@/features/persons/paths";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { ApiError } from "@/lib/api-client";
import type { CreateConversationSessionResponse } from "@/types/api/conversation-sessions";

import { REFLECTION_PATH } from "./paths";
import { takePendingProposal } from "./pending-proposal";

type ProposalSession = CreateConversationSessionResponse;
type ProposalError = "unknown" | "planRestricted";

type ViewState =
  | { type: "loading" }
  | { type: "error"; error: ProposalError }
  | {
      type: "ready";
      session: ProposalSession;
      stageUpdateError: "none" | ProposalError;
    }
  | { type: "advancing"; session: ProposalSession };

function isPlanRestrictionError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
      error.code === "FAMILY_PLAN_REQUIRED")
  );
}

// UI-011 AI会話提案(画面設計6.11)。
export function ProposalView() {
  const { push, replace } = useRouter();
  const { getIdToken } = useAuth();
  const personId = useSelectedPerson();
  // 通常遷移(UI-010からの成功直後)では、POSTのResponseをそのまま初期状態に
  // 使い、GETをやり直さない(画面設計6.11)。再読み込み・直接アクセス・
  // 再開では何も受け渡されていないため、effect側のGETで復元する。
  // 生成中に本人が切り替わった場合、届いたResponseは選択中の本人のもの
  // ではない可能性があるため、person_idが一致するときだけ使う
  const [state, setState] = useState<ViewState>(() => {
    const pending = takePendingProposal();
    if (
      pending !== null &&
      pending.current_stage === "proposal" &&
      pending.person_id === personId
    ) {
      return { type: "ready", session: pending, stageUpdateError: "none" };
    }
    return { type: "loading" };
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (personId === null) {
      replace(HOME_PATH);
      return;
    }

    // 初期状態で受け渡し済みの提案を使った場合は、GETを行わない
    if (state.type !== "loading") {
      return;
    }

    let cancelled = false;

    async function run(id: string) {
      try {
        const token = await getIdToken();
        const session = await fetchConversationSession(token, id);
        if (cancelled) {
          return;
        }
        if (session === null) {
          setState({ type: "error", error: "unknown" });
          return;
        }
        if (session.current_stage === "reflection") {
          replace(REFLECTION_PATH);
          return;
        }
        if (session.current_stage !== "proposal") {
          replace(HOME_PATH);
          return;
        }
        setState({ type: "ready", session, stageUpdateError: "none" });
      } catch (error) {
        if (!cancelled) {
          setState({
            type: "error",
            error: isPlanRestrictionError(error) ? "planRestricted" : "unknown",
          });
        }
      }
    }

    void run(personId);

    return () => {
      cancelled = true;
    };
  }, [personId, getIdToken, replace, attempt, state.type]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  function handleLater() {
    // sessionはproposalのまま保持する(画面設計6.11「途中離脱」)
    push(HOME_PATH);
  }

  async function handleAdvanceToReflection(session: ProposalSession) {
    setState({ type: "advancing", session });
    try {
      const token = await getIdToken();
      await updateConversationSessionStage(token, session.id, "reflection");
      // stageのResponseはsession全体を含まないため、表示済みの提案を保持する。
      setPendingReflection({
        id: session.id,
        person_id: session.person_id,
        selected_item_id: session.selected_item_id,
        opening_phrase: session.opening_phrase,
        follow_up_phrases: session.follow_up_phrases,
        conversation_note: null,
        current_stage: "reflection",
      });
      push(REFLECTION_PATH);
      return;
    } catch (error) {
      if (isPlanRestrictionError(error)) {
        setState({
          type: "ready",
          session,
          stageUpdateError: "planRestricted",
        });
        return;
      }
      // Response未受信・409(INVALID_STAGE_TRANSITION)は、更新自体は
      // 成功している可能性があるため、summaryで利用可否と段階を確認してから
      // 復旧する(API設計14章・画面設計6.11)
      const shouldConfirm =
        error instanceof ApiError &&
        (error.status === 0 || error.code === "INVALID_STAGE_TRANSITION");
      if (shouldConfirm) {
        try {
          const token = await getIdToken();
          const summary = await fetchConversationSessionSummary(
            token,
            session.person_id,
          );
          if (summary.recording_access !== "allowed") {
            setState({
              type: "ready",
              session,
              stageUpdateError: "planRestricted",
            });
            return;
          }
          if (
            summary.session_id === session.id &&
            summary.current_stage === "reflection"
          ) {
            // 復旧時は別タブ等で保存済みの原文がある可能性があるため、
            // UI-012側の本文付きGETで最新内容を取得する。
            push(REFLECTION_PATH);
            return;
          }
        } catch (confirmError) {
          if (isPlanRestrictionError(confirmError)) {
            setState({
              type: "ready",
              session,
              stageUpdateError: "planRestricted",
            });
            return;
          }
          // 確認自体に失敗した場合は、下の失敗表示にフォールバックする
        }
      }
      // 状態更新に失敗した場合、UI-011に留まり提案内容を失わない(画面設計6.11)
      setState({ type: "ready", session, stageUpdateError: "unknown" });
    }
  }

  if (state.type === "loading") {
    return (
      <PageLayout>
        <LoadingState />
      </PageLayout>
    );
  }

  if (state.type === "error") {
    const isPlanRestricted = state.error === "planRestricted";
    return (
      <PageLayout>
        <div className="flex flex-1 flex-col gap-4">
          <ErrorState
            title={
              isPlanRestricted
                ? "この方の会話は現在保存できません"
                : "会話提案を取得できませんでした"
            }
            message={
              isPlanRestricted
                ? "現在、この方の会話を保存できません。ホームに戻り、ご利用状況をご確認ください。"
                : "通信環境を確認して、もう一度お試しください。"
            }
          />
          {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
          <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
            {isPlanRestricted ? (
              <Button onClick={handleLater}>ホームへ戻る</Button>
            ) : (
              <Button onClick={handleRetry}>もう一度試す</Button>
            )}
          </div>
        </div>
      </PageLayout>
    );
  }

  const { session } = state;
  const isAdvancing = state.type === "advancing";

  return (
    <PageLayout className="gap-8">
      <AccentSection title="おすすめの話しかけ方">
        <AccentCard tone="coral">
          <p className="text-xl font-semibold text-foreground">
            {session.opening_phrase}
          </p>
        </AccentCard>
      </AccentSection>

      {session.follow_up_phrases.length > 0 && (
        <AccentSection title="次の一歩">
          <ul className="flex flex-col gap-3">
            {session.follow_up_phrases.map((phrase, index) => (
              <li key={index}>
                <AccentCard tone="sage">
                  <p className="text-lg font-semibold text-foreground">
                    {phrase}
                  </p>
                </AccentCard>
              </li>
            ))}
          </ul>
        </AccentSection>
      )}

      <p className="text-base text-muted">
        話しにくそうなときは、無理に質問を重ねなくて大丈夫です。
      </p>

      {state.type === "ready" && state.stageUpdateError !== "none" && (
        <ErrorState
          title="振り返りへ進めませんでした"
          message={
            state.stageUpdateError === "planRestricted"
              ? "現在、この方の会話を保存できません。ホームに戻り、ご利用状況をご確認ください。"
              : "通信環境を確認して、もう一度お試しください。会話提案の内容は保持しています。"
          }
        />
      )}

      {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる(mt-auto)。
          画面の下端にはくっつけず、上下に余白を取る(pt-12・pb-10) */}
      <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
        <Button
          onClick={() => handleAdvanceToReflection(session)}
          disabled={
            isAdvancing ||
            (state.type === "ready" &&
              state.stageUpdateError === "planRestricted")
          }
        >
          {isAdvancing ? "処理中..." : "振り返る"}
        </Button>
        <Button
          variant="secondary"
          onClick={handleLater}
          disabled={isAdvancing}
        >
          あとで再開する
        </Button>
      </div>
    </PageLayout>
  );
}
