"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { IllustrationSpace } from "@/components/brand/Illustration";
import { PageLayout } from "@/components/layout/PageLayout";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  createConversationSession,
  fetchConversationSession,
  fetchConversationSessionSummary,
} from "@/features/conversation-session/api";
import {
  getTriggerBackTarget,
  toProposalSelection,
  useConversationPreparation,
} from "@/features/conversation-preparation";
import { CONVERSATION_THEME_PATH, HOME_PATH } from "@/features/persons/paths";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { ApiError } from "@/lib/api-client";

import {
  ITEMS_PATH,
  PAST_WORDS_PATH,
  PROPOSAL_PATH,
  REFLECTION_PATH,
} from "./paths";
import { setPendingProposal } from "./pending-proposal";

const MAX_TRIGGER_LENGTH = 200;

type FormState =
  | { type: "idle"; trigger: string }
  | { type: "submitting"; trigger: string }
  | { type: "rateLimited"; trigger: string; retryAfterSeconds: number | null }
  | { type: "aiFailed"; trigger: string }
  | { type: "planRestricted"; trigger: string }
  | { type: "error"; trigger: string };

// UI-010 今回のきっかけ入力(画面設計6.10)。
export function TriggerForm() {
  const { push, replace } = useRouter();
  const { getIdToken } = useAuth();
  const personId = useSelectedPerson();
  // 遷移前に選択を消すと、下の未選択ガードが先に動いてテーマ画面へ戻る。
  // 会話フローを離れたときにProviderごと破棄されるため、ここでは消さない。
  const { selection } = useConversationPreparation();
  const [state, setState] = useState<FormState>({ type: "idle", trigger: "" });

  const proposalSelection = toProposalSelection(selection);

  // 本人未選択ならホームへ戻す(#62・#67の規約。ホーム側で/personsへの
  // 復元を行う)。本人は選択済みで項目選択が終わっていない場合は、
  // テーマ選択(#67)へ戻す(画面設計6.10)
  useEffect(() => {
    if (personId === null) {
      replace(HOME_PATH);
    } else if (proposalSelection === null) {
      replace(CONVERSATION_THEME_PATH);
    }
  }, [proposalSelection, personId, replace]);

  // Retry-Afterが示す時間が経過するまで再試行させない(API設計4.3・14章)
  useEffect(() => {
    if (state.type !== "rateLimited" || state.retryAfterSeconds === null) {
      return;
    }
    const trigger = state.trigger;
    const timer = setTimeout(() => {
      setState({ type: "idle", trigger });
    }, state.retryAfterSeconds * 1000);
    return () => clearTimeout(timer);
  }, [state]);

  if (proposalSelection === null || personId === null) {
    return null;
  }

  const isBusy =
    state.type === "submitting" ||
    (state.type === "rateLimited" && state.retryAfterSeconds !== null);
  const isOverLimit = state.trigger.length > MAX_TRIGGER_LENGTH;

  function handleTriggerChange(value: string) {
    if (isBusy) {
      return;
    }
    // 画面設計6.10:自動で文章を切り詰めない。超過時は入力を保持したまま
    // 案内し、送信側(isOverLimit)で止める
    setState((current) =>
      current.type === "planRestricted"
        ? { type: "planRestricted", trigger: value }
        : { type: "idle", trigger: value },
    );
  }

  function handleBack() {
    if (isBusy) {
      return;
    }
    const target = getTriggerBackTarget(selection);
    push(target === "pastWords" ? PAST_WORDS_PATH : ITEMS_PATH);
  }

  // Response未受信などで成否が分からない場合、本文を含まないsummaryで
  // 利用可否と現在の段階を確認する。本文取得が許可されたproposalだけ
  // 既存の復旧処理へ接続する(API設計17.2.3)
  const recoverAfterUnknownResult = async (trigger: string) => {
    try {
      const token = await getIdToken();
      const summary = await fetchConversationSessionSummary(token, personId);
      if (summary.recording_access !== "allowed") {
        setState({ type: "planRestricted", trigger });
        return;
      }
      if (!summary.has_session || summary.current_stage === null) {
        setState({ type: "error", trigger });
        return;
      }

      if (summary.current_stage === "proposal") {
        const session = await fetchConversationSession(token, personId);
        if (
          session === null ||
          session.id !== summary.session_id ||
          session.current_stage !== "proposal"
        ) {
          setState({ type: "error", trigger });
          return;
        }
        // 取得済みの提案をUI-011へ引き継ぎ、重ねてGETしないようにする
        setPendingProposal(session);
        push(PROPOSAL_PATH);
      } else if (summary.current_stage === "reflection") {
        push(REFLECTION_PATH);
      } else {
        push(HOME_PATH);
      }
    } catch (error) {
      setState({
        type:
          error instanceof ApiError &&
          (error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
            error.code === "FAMILY_PLAN_REQUIRED")
            ? "planRestricted"
            : "error",
        trigger,
      });
    }
  };

  const handleSubmit = async () => {
    if (isBusy || isOverLimit) {
      return;
    }
    const trigger = state.trigger;
    const normalizedTrigger = trigger.trim() === "" ? null : trigger;
    setState({ type: "submitting", trigger });

    try {
      const token = await getIdToken();
      const created = await createConversationSession(token, personId, {
        ...proposalSelection,
        trigger: normalizedTrigger,
      });
      // UI-011は、通常遷移ではこのResponseをそのまま表示する(画面設計6.11)
      setPendingProposal(created);
      push(PROPOSAL_PATH);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setState({ type: "error", trigger });
        return;
      }

      if (error.status === 0) {
        await recoverAfterUnknownResult(trigger);
        return;
      }

      if (error.code === "RATE_LIMIT_EXCEEDED") {
        setState({
          type: "rateLimited",
          trigger,
          retryAfterSeconds: error.retryAfter,
        });
        return;
      }

      if (error.code === "CONVERSATION_SESSION_EXISTS") {
        await recoverAfterUnknownResult(trigger);
        return;
      }

      if (error.code === "AI_PROPOSAL_FAILED") {
        setState({ type: "aiFailed", trigger });
        return;
      }

      if (
        error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
        error.code === "FAMILY_PLAN_REQUIRED"
      ) {
        setState({ type: "planRestricted", trigger });
        return;
      }

      setState({ type: "error", trigger });
    }
  };

  return (
    <PageLayout className="gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="trigger" className="text-lg font-semibold">
          今回のきっかけ(任意)
        </label>
        <textarea
          id="trigger"
          value={state.trigger}
          disabled={isBusy}
          onChange={(event) => handleTriggerChange(event.target.value)}
          rows={5}
          className="w-full rounded-lg border border-accent-border bg-surface px-3 py-2 text-foreground disabled:opacity-50"
        />
        <p
          className={`text-right text-sm ${isOverLimit ? "text-error" : "text-muted"}`}
        >
          {state.trigger.length} / {MAX_TRIGGER_LENGTH}文字
        </p>
      </div>

      {isOverLimit && (
        <ErrorState
          title="文字数を確認してください"
          message={`${MAX_TRIGGER_LENGTH}文字以内にすると進めます。入力内容は保持しています。`}
        />
      )}

      {state.type === "rateLimited" && (
        <ErrorState
          title="しばらくお待ちください"
          message={
            state.retryAfterSeconds !== null
              ? `短時間に多くリクエストが送られたため、${state.retryAfterSeconds}秒ほどお待ちください。自動的に再試行できるようになります。`
              : "短時間に多くリクエストが送られたため、少し時間をおいてからもう一度お試しください。入力を保持していますので、よろしければそのまま再試行してください。"
          }
        />
      )}
      {state.type === "aiFailed" && (
        <ErrorState
          title="提案を生成できませんでした"
          message="入力内容は保持しています。もう一度お試しください。"
        />
      )}
      {state.type === "error" && (
        <ErrorState
          title="通信に失敗しました"
          message="入力内容は保持しています。もう一度お試しください。"
        />
      )}
      {state.type === "planRestricted" && (
        <ErrorState
          title="現在、この方の会話を保存できません"
          message="ホームに戻り、ご利用状況をご確認ください。入力内容はこの画面に保持しています。"
        />
      )}

      {/* 入力欄と、下のボタンの間の空いた場所に、ノートのイラスト(飾り) */}
      <IllustrationSpace name="book" />

      {/* 完成想定のとおり、「戻る」(補助)と「進む」(主)を、画面の下で横に並べる */}
      <div className="mt-auto flex gap-3 pt-12 pb-10">
        <Button
          variant="secondary"
          onClick={handleBack}
          disabled={isBusy}
          className="flex-1"
        >
          戻る
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={isBusy || isOverLimit || state.type === "planRestricted"}
          className="flex-1"
        >
          {state.type === "submitting"
            ? "生成中..."
            : state.type === "rateLimited" && state.retryAfterSeconds !== null
              ? "少し待ってから再試行できます"
              : "進む"}
        </Button>
      </div>
    </PageLayout>
  );
}
