"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  fetchConversationSession,
  updateConversationSessionStage,
} from "@/features/conversation-session/api";
import { CONVERSATION_CONFIRMATION_PATH } from "@/features/conversation-session/paths";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { HOME_PATH } from "@/features/persons/paths";
import { ApiError } from "@/lib/api-client";
import type { DraftCandidate } from "@/types/api/conversation-sessions";

import {
  canSaveDraft,
  createManualCandidate,
  findUnresolvedCandidates,
  isBlankCandidate,
  isCancelableCandidate,
  parseDraftCandidates,
} from "../draft-candidates";
import {
  DraftValidationError,
  useDraftAutosave,
} from "../hooks/useDraftAutosave";
import { CandidateCard } from "./CandidateCard";

type ReviewSession = {
  id: string;
  conversationNote: string;
  candidates: DraftCandidate[];
};

type ReviewState =
  | { type: "loading" }
  | { type: "error"; key: string; kind: "unknown" | "planRestricted" }
  | { type: "ready"; key: string; session: ReviewSession };

function isPlanRestrictionError(error: unknown): error is ApiError & {
  code: "FREE_PERSON_SELECTION_REQUIRED" | "FAMILY_PLAN_REQUIRED";
} {
  return (
    error instanceof ApiError &&
    (error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
      error.code === "FAMILY_PLAN_REQUIRED")
  );
}

// UI-013 AI整理結果の確認・修正(画面設計6.13)。
// 通常遷移・再開・再読み込みのいずれも、途中会話取得API(10.2)の保存済み内容を使う。
// 本人が変わったときは前の内容を表示しない
export function ReviewScreen() {
  const { replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const personId = useSelectedPerson();
  const [state, setState] = useState<ReviewState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const key = user && personId ? `${user.uid}:${personId}` : null;
  const visibleState: ReviewState =
    state.type !== "loading" && state.key === key ? state : { type: "loading" };

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    if (status !== "signedIn" || !user) {
      return;
    }
    if (!personId) {
      replace(HOME_PATH);
      return;
    }

    let cancelled = false;
    const requestKey = `${user.uid}:${personId}`;

    async function load(id: string) {
      try {
        const token = await getIdToken();
        const session = await fetchConversationSession(token, id);
        // review段階の途中会話だけを表示する。AI整理前(draft_candidatesがnull)や
        // 形式が不正な候補は、一部だけ表示せずErrorとして扱う
        const candidates =
          session?.current_stage === "review"
            ? parseDraftCandidates(session.draft_candidates)
            : null;
        if (!session || candidates === null) {
          throw new Error("REVIEW_SESSION_NOT_FOUND");
        }
        if (!cancelled) {
          setState({
            type: "ready",
            key: requestKey,
            session: {
              id: session.id,
              conversationNote: session.conversation_note ?? "",
              candidates,
            },
          });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            type: "error",
            key: requestKey,
            kind: isPlanRestrictionError(error) ? "planRestricted" : "unknown",
          });
        }
      }
    }

    void load(personId);
    return () => {
      cancelled = true;
    };
  }, [status, user, personId, getIdToken, replace, attempt]);

  return (
    <PageLayout className="gap-6">
      {visibleState.type === "loading" && <LoadingState />}
      {visibleState.type === "error" && (
        <div className="flex flex-1 flex-col gap-4">
          <ErrorState
            title={
              visibleState.kind === "planRestricted"
                ? "現在、この方の会話を開けません"
                : "AIの整理結果を開けませんでした"
            }
            message={
              visibleState.kind === "planRestricted"
                ? "ホームに戻り、ご利用状況をご確認ください。"
                : "通信環境や途中の会話を確認して、もう一度お試しください。"
            }
          />
          {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
          <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
            {visibleState.kind === "unknown" && (
              <Button
                onClick={() => {
                  setState({ type: "loading" });
                  setAttempt((value) => value + 1);
                }}
              >
                もう一度試す
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={() => replace(HOME_PATH)}
            >
              ホームへ戻る
            </Button>
          </div>
        </div>
      )}
      {visibleState.type === "ready" && (
        <ReviewEditor
          key={visibleState.session.id}
          session={visibleState.session}
          getIdToken={getIdToken}
        />
      )}
    </PageLayout>
  );
}

// 「内容を確認する」で先へ進めなかった理由
type ProceedError = "invalidText" | "unresolved" | "saveFailed" | "stageFailed";

// 「あとで再開する」で保存できなかったときに表示する、離脱の確認
type LeaveConfirm =
  "invalidText" | "saveFailed" | "planRestricted" | "blocked" | null;

const PROCEED_ERROR_MESSAGES: Record<
  ProceedError,
  { title: string; message: string }
> = {
  invalidText: {
    title: "入力内容を確認してください",
    message: "内容が空欄、または300文字を超えている候補があります。",
  },
  unresolved: {
    title: "分類を選び直してください",
    message:
      "「判断できない・曖昧」のまま「記録に残す」になっている候補があります。分類を選び直すか、「記録に残す」を外してください。",
  },
  saveFailed: {
    title: "保存できませんでした",
    message:
      "編集中の内容はこの画面に残っています。通信環境を確認して、もう一度お試しください。",
  },
  stageFailed: {
    title: "最終確認へ進めませんでした",
    message:
      "編集した内容は保存されています。通信環境を確認して、もう一度お試しください。",
  },
};

const LEAVE_CONFIRM_MESSAGES: Record<
  Exclude<LeaveConfirm, null>,
  { title: string; message: string; confirmLabel: string }
> = {
  // 画面設計6.13「Validation不成立の未保存変更がある場合」の確認文
  invalidText: {
    title: "保存できていない変更があります",
    message: "未保存の変更は失われます。保存済みの内容で、あとで再開しますか？",
    confirmLabel: "保存済みの内容でホームへ戻る",
  },
  saveFailed: {
    title: "保存できませんでした",
    message:
      "保存されているところまででホームへ戻ると、この画面でまだ保存できていない変更は失われます。",
    confirmLabel: "保存されているところまででホームへ戻る",
  },
  planRestricted: {
    title: "このままホームへ戻りますか？",
    message:
      "この画面で編集した内容は保存されていません。ホームへ戻ると失われます。",
    confirmLabel: "ホームへ戻る",
  },
  blocked: {
    title: "未保存の変更を破棄しますか？",
    message:
      "この画面の未保存の変更は失われます。ホームで会話の状態をご確認ください。",
    confirmLabel: "変更を破棄してホームへ戻る",
  },
};

function ReviewEditor({
  session,
  getIdToken,
}: {
  session: ReviewSession;
  getIdToken: () => Promise<string>;
}) {
  const { push } = useRouter();
  const {
    candidates,
    updateCandidates,
    flush,
    saveStatus,
    hasUnsavedChanges,
    blockedReason,
    discard,
    blockPlanRestriction,
    submittedDraftIds,
  } = useDraftAutosave(session.id, session.candidates, getIdToken);
  const [busy, setBusy] = useState(false);
  const [proceedError, setProceedError] = useState<ProceedError | null>(null);
  const [leaveConfirm, setLeaveConfirm] = useState<LeaveConfirm>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function changeCandidate(next: DraftCandidate) {
    setProceedError(null);
    updateCandidates((current) =>
      current.map((candidate) =>
        candidate.draft_id === next.draft_id ? next : candidate,
      ),
    );
  }

  // 空欄の候補がある間は追加しない(空欄の候補を複数作らない)
  const hasBlankCandidate = candidates.some(isBlankCandidate);
  // 空欄の候補の案内は、取り消せる候補(新規・未送信)と取り消せない候補
  // (AI生成・保存済み・送信済み)で分け、両方あれば両方を表示する(画面設計6.13)
  const hasCancelableBlank = candidates.some((candidate) =>
    isCancelableCandidate(candidate, submittedDraftIds),
  );
  const hasUncancelableBlank = candidates.some(
    (candidate) =>
      isBlankCandidate(candidate) &&
      !isCancelableCandidate(candidate, submittedDraftIds),
  );
  const blankNoteIds = [
    hasCancelableBlank && "add-candidate-blank-cancelable-note",
    hasUncancelableBlank && "add-candidate-blank-uncancelable-note",
  ].filter(Boolean);

  function addCandidate() {
    if (hasBlankCandidate) {
      return;
    }
    setProceedError(null);
    updateCandidates((current) => [...current, createManualCandidate()]);
  }

  // 追加したが入力をやめた空欄の候補だけを、画面から取り除く。
  // 取り除いた後は通常どおり自動保存・最終確認へ進める
  function cancelCandidate(draftId: string) {
    setProceedError(null);
    updateCandidates((current) =>
      current.filter(
        (candidate) =>
          candidate.draft_id !== draftId ||
          !isCancelableCandidate(candidate, submittedDraftIds),
      ),
    );
  }

  // 画面設計6.13「内容を確認する」：Validation → 最新候補を保存 → stage更新 → UI-014。
  // 保存に失敗した場合はstageを更新せず、古い候補のままconfirmationへ進まない
  async function handleProceed() {
    if (busy || blockedReason !== null) {
      return;
    }
    if (!canSaveDraft(candidates)) {
      setProceedError("invalidText");
      return;
    }
    if (findUnresolvedCandidates(candidates).length > 0) {
      setProceedError("unresolved");
      return;
    }
    setBusy(true);
    setProceedError(null);
    try {
      const saved = await flush();
      if (!saved) {
        return;
      }
    } catch (error) {
      if (mounted.current) {
        setProceedError(
          isPlanRestrictionError(error)
            ? null
            : error instanceof DraftValidationError
              ? "invalidText"
              : "saveFailed",
        );
        setBusy(false);
      }
      return;
    }
    try {
      const token = await getIdToken();
      await updateConversationSessionStage(token, session.id, "confirmation");
    } catch (error) {
      if (mounted.current) {
        if (isPlanRestrictionError(error)) {
          blockPlanRestriction(error);
        } else {
          setProceedError("stageFailed");
        }
        setBusy(false);
      }
      return;
    }
    if (mounted.current) {
      push(CONVERSATION_CONFIRMATION_PATH);
    }
  }

  // 画面設計6.13「あとで再開する」：保存できる変更は即時保存してからホームへ戻る。
  // 保存できない場合は、保存済みの内容で離脱するかを確認する
  async function handleContinueLater() {
    if (busy) {
      return;
    }
    if (blockedReason !== null) {
      if (blockedReason === "planRestricted" && !hasUnsavedChanges) {
        discard();
        push(HOME_PATH);
      } else {
        setLeaveConfirm(
          blockedReason === "planRestricted" ? "planRestricted" : "blocked",
        );
      }
      return;
    }
    if (!canSaveDraft(candidates)) {
      setLeaveConfirm("invalidText");
      return;
    }
    setBusy(true);
    try {
      const saved = await flush();
      if (saved && mounted.current) {
        push(HOME_PATH);
      }
    } catch (error) {
      if (mounted.current) {
        setLeaveConfirm(
          error instanceof DraftValidationError ? "invalidText" : "saveFailed",
        );
        setBusy(false);
      }
    }
  }

  const proceedMessage = proceedError
    ? PROCEED_ERROR_MESSAGES[proceedError]
    : null;
  const leaveMessage = leaveConfirm
    ? LEAVE_CONFIRM_MESSAGES[leaveConfirm]
    : null;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">AIの整理結果を確認する</h1>
        <p className="mt-2 text-sm text-muted">
          元の振り返りと見比べて、内容や分類を確認・修正してください。記録に残すかどうかも選べます。
        </p>
      </div>

      <details className="rounded-lg border border-border bg-surface px-4 py-3">
        <summary className="cursor-pointer font-semibold">
          元の振り返りを見る
        </summary>
        <p className="mt-3 whitespace-pre-wrap text-sm">
          {session.conversationNote}
        </p>
      </details>

      {candidates.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface px-4 py-4 text-sm">
          AIが整理できる内容は見つかりませんでした。元の振り返りを確認し、AIの整理から漏れている内容がある場合だけ「AI整理にない内容を追加」から追加してください。何も追加せずに進むこともできます。
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {candidates.map((candidate, index) => (
            <CandidateCard
              key={candidate.draft_id}
              candidate={candidate}
              index={index}
              onChange={changeCandidate}
              onCancel={
                isCancelableCandidate(candidate, submittedDraftIds)
                  ? () => cancelCandidate(candidate.draft_id)
                  : undefined
              }
            />
          ))}
        </ul>
      )}

      <div>
        <Button
          type="button"
          variant="secondary"
          onClick={addCandidate}
          disabled={hasBlankCandidate}
          aria-describedby={
            blankNoteIds.length > 0 ? blankNoteIds.join(" ") : undefined
          }
          className="w-full sm:w-auto"
        >
          AI整理にない内容を追加
        </Button>
        <p className="mt-2 text-sm text-muted">
          元の振り返りにあるのに、AIの整理に含まれていない内容だけを追加してください。
        </p>
        {hasCancelableBlank && (
          <p
            id="add-candidate-blank-cancelable-note"
            className="mt-2 text-sm text-muted"
          >
            空欄の候補があります。内容を入力するか、「追加を取り消す」を選んでください。
          </p>
        )}
        {hasUncancelableBlank && (
          <p
            id="add-candidate-blank-uncancelable-note"
            className="mt-2 text-sm text-muted"
          >
            空欄の候補は保存できません。内容を入力してください。記録に含めない場合も、内容を入力したうえで「記録に残す」を外してください。
          </p>
        )}
      </div>

      <div aria-live="polite" className="text-sm text-muted">
        {saveStatus === "saving" && "保存中です…"}
        {saveStatus !== "saving" &&
          hasUnsavedChanges &&
          (blockedReason === "planRestricted"
            ? "保存できていない変更があります"
            : "未保存の変更があります")}
        {saveStatus === "saved" && !hasUnsavedChanges && "途中まで保存しました"}
      </div>

      {blockedReason !== null && (
        <ErrorState
          title={
            blockedReason === "planRestricted"
              ? "現在、この方の会話を保存できません"
              : blockedReason === "notFound"
                ? "この会話が見つかりません"
                : "会話の状態が変わっています"
          }
          message={
            blockedReason === "planRestricted"
              ? hasUnsavedChanges
                ? "編集中の内容はこの画面を開いている間だけ残り、画面を離れると失われます。必要な場合は、離れる前に内容を控えてください。ホームに戻り、ご利用状況をご確認ください。"
                : "ホームに戻り、ご利用状況をご確認ください。"
              : "この画面からは保存できません。編集中の内容はこの画面に残っています。ホームに戻って現在の状態をご確認ください。"
          }
        />
      )}
      {saveStatus === "error" &&
        blockedReason === null &&
        proceedError === null && (
          <div className="flex flex-col items-start gap-2">
            <ErrorState
              title="保存できませんでした"
              message="編集中の内容はこの画面に残っています。通信環境を確認して再保存してください。"
            />
            <Button onClick={() => void flush().catch(() => {})}>
              再保存する
            </Button>
          </div>
        )}
      {proceedMessage && (
        <ErrorState
          title={proceedMessage.title}
          message={proceedMessage.message}
        />
      )}

      {/* 主要操作を上に、縦に並べる(UI-011・012・014と同じ)。画面が長いため、内容の下に置く */}
      <div className="flex flex-col gap-3 pt-4 pb-10 sm:items-start">
        <Button
          onClick={() => void handleProceed()}
          disabled={busy || blockedReason !== null}
        >
          内容を確認する
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void handleContinueLater()}
          disabled={busy}
        >
          {blockedReason === null ? "あとで再開する" : "ホームへ戻る"}
        </Button>
      </div>

      <ConfirmDialog
        open={leaveMessage !== null}
        title={leaveMessage?.title ?? ""}
        message={leaveMessage?.message ?? ""}
        confirmLabel={leaveMessage?.confirmLabel}
        cancelLabel="編集を続ける"
        onConfirm={() => {
          // 明示的に選んだ場合だけ、保存できない画面上の変更を破棄して戻る。
          // Backendに保存済みのdraft_candidatesとsession(review)は残る
          discard();
          push(HOME_PATH);
        }}
        onCancel={() => setLeaveConfirm(null)}
      />
    </div>
  );
}
