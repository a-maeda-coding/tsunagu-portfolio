"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { PageLayout } from "@/components/layout/PageLayout";
import { AccentCard, AccentSection } from "@/components/ui/AccentCard";
import { Button, getButtonClassName } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useConversationPreparation } from "@/features/conversation-preparation";
import { RECORDS_PATH } from "@/features/conversation-records/paths";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { HOME_PATH } from "@/features/persons/paths";
import { ApiError } from "@/lib/api-client";
import type {
  ConversationSession,
  DraftCandidate,
} from "@/types/api/conversation-sessions";

import {
  completeConversationSession,
  fetchConversationSession,
  updateConversationSessionStage,
} from "../api";
import { parseConfirmationCandidates } from "../confirmation-candidates";
import { CONVERSATION_COMPLETE_PATH, CONVERSATION_REVIEW_PATH } from "../paths";
import { findSelectedLabels, type SelectedLabels } from "../selected-labels";
import { useConversationCompletion } from "./ConversationCompletionProvider";

// 補助操作の見た目は、共通のButtonの補助操作(secondary)と同じにする
const linkClassName = getButtonClassName("secondary");

const secondaryButtonClassName = getButtonClassName("secondary");

// key：どの利用者のどの本人についての結果か(「利用者ID:本人ID」)。
// いまの利用者・本人と一致するときだけ表示し、前の本人の内容を残さない。
// unavailable：途中会話がない、または最終確認(confirmation)の段階ではない
// invalid：保存する内容を確認できない(候補が未生成・形が不正・分類が未確定のまま等)
type ConfirmationState =
  | { type: "loading" }
  | { type: "error"; key: string; kind: "unknown" | "planRestricted" }
  | { type: "unavailable"; key: string }
  | { type: "invalid"; key: string }
  | {
      type: "ready";
      key: string;
      session: ConversationSession;
      labels: SelectedLabels;
      candidates: DraftCandidate[];
    };

// 保存の失敗を、利用者への案内の違いごとに分ける(画面設計6.14、API設計10.7・14.3)
type SaveErrorKind =
  | "unknown" // 通信不明・5xx等。保存結果が分からない(同じ操作を再実行してよい)
  | "invalidated" // 409 RECORD_INVALIDATED。以前に保存した記録が取消済み
  | "invalid-stage" // 409 INVALID_STAGE
  | "validation" // 422
  | "not-found" // 404
  | "forbidden" // 403 ACCESS_DENIED
  | "planRestricted"; // 409 FREE_PERSON_SELECTION_REQUIRED / 403 FAMILY_PLAN_REQUIRED

type EditErrorKind = "unknown" | "planRestricted";

function isPlanRestrictionError(error: unknown): error is ApiError & {
  code: "FREE_PERSON_SELECTION_REQUIRED" | "FAMILY_PLAN_REQUIRED";
} {
  return (
    error instanceof ApiError &&
    (error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
      error.code === "FAMILY_PLAN_REQUIRED")
  );
}

function classifySaveError(error: unknown): SaveErrorKind {
  if (error instanceof ApiError) {
    if (error.status === 409 && error.code === "RECORD_INVALIDATED") {
      return "invalidated";
    }
    if (isPlanRestrictionError(error)) {
      return "planRestricted";
    }
    if (error.status === 409) {
      return "invalid-stage";
    }
    if (error.status === 422) {
      return "validation";
    }
    if (error.status === 404) {
      return "not-found";
    }
    if (error.status === 403) {
      return "forbidden";
    }
  }
  return "unknown";
}

const SAVE_ERROR_MESSAGES: Record<
  SaveErrorKind,
  { title: string; message: string }
> = {
  unknown: {
    title: "保存結果を確認できませんでした",
    message:
      "通信環境を確認して、もう一度保存してください。同じ操作を繰り返しても、二重に保存されることはありません。",
  },
  invalidated: {
    title: "この記録は取り消されています",
    message:
      "以前に保存された記録が、すでに取り消されています。保存は完了しないため、記録一覧をご確認ください。",
  },
  "invalid-stage": {
    title: "最終確認の段階ではありません",
    message: "会話の状態が変わりました。ホームから、もう一度ご確認ください。",
  },
  validation: {
    title: "保存できない内容があります",
    message: "「修正する」から、内容を確認してください。",
  },
  "not-found": {
    title: "途中の会話が見つかりません",
    message: "ホームから、もう一度ご確認ください。",
  },
  forbidden: {
    title: "この会話は保存できません",
    message: "ホームから、もう一度ご確認ください。",
  },
  planRestricted: {
    title: "現在、この方の会話を保存できません",
    message: "ホームに戻り、ご利用状況をご確認ください。",
  },
};

// UI-014 最終確認(画面設計6.14)。
// 保存する内容を、本人のことばと、あなたの気づきを分けて確認し、正式保存する。
// 保存の失敗では、途中会話を保持したままこの画面に留まり、操作で再実行できる
export function FinalConfirmation() {
  const { push, replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const personId = useSelectedPerson();
  const { selection } = useConversationPreparation();
  const { markCompleted } = useConversationCompletion();

  const userId = user?.uid ?? null;
  const [state, setState] = useState<ConfirmationState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [isGoingBack, setIsGoingBack] = useState(false);
  // 保存・修正の失敗の案内が、どの表示(key)に対するものか
  const [saveError, setSaveError] = useState<{
    key: string;
    kind: SaveErrorKind;
  } | null>(null);
  const [editError, setEditError] = useState<{
    key: string;
    kind: EditErrorKind;
  } | null>(null);
  const savingRef = useRef(false);
  const goingBackRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const viewKey =
    userId !== null && personId !== null ? `${userId}:${personId}` : null;
  const viewKeyRef = useRef(viewKey);
  useEffect(() => {
    viewKeyRef.current = viewKey;
  }, [viewKey]);

  // 表示対象(利用者・本人)が変わったら、保存・修正の失敗の案内を破棄する
  const [prevViewKey, setPrevViewKey] = useState(viewKey);
  if (prevViewKey !== viewKey) {
    setPrevViewKey(viewKey);
    setSaveError(null);
    setEditError(null);
  }

  const visibleState: ConfirmationState =
    state.type !== "loading" && state.key === viewKey
      ? state
      : { type: "loading" };

  // 通常の遷移では#67・#71の選択の名前を使い、再開・再読み込みで消えている場合は復元する
  const selectedThemeName = selection.theme?.name ?? null;
  const selectedItemName = selection.item?.name ?? null;
  const selectedItemId = selection.item?.id ?? null;

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    if (status !== "signedIn" || userId === null) {
      return;
    }
    if (personId === null) {
      replace(HOME_PATH);
      return;
    }

    let cancelled = false;
    const key = `${userId}:${personId}`;

    async function load(currentPersonId: string) {
      try {
        const token = await getIdToken();
        const session = await fetchConversationSession(token, currentPersonId);
        if (cancelled) {
          return;
        }
        if (
          session === null ||
          session.person_id !== currentPersonId ||
          session.current_stage !== "confirmation"
        ) {
          setState({ type: "unavailable", key });
          return;
        }

        const candidates = parseConfirmationCandidates(
          session.draft_candidates,
        );
        const note = session.conversation_note;
        if (candidates === null || note === null || note.trim() === "") {
          setState({ type: "invalid", key });
          return;
        }

        const labels: SelectedLabels =
          selectedItemId === session.selected_item_id &&
          selectedThemeName !== null &&
          selectedItemName !== null
            ? { theme: selectedThemeName, item: selectedItemName }
            : await findSelectedLabels(session.selected_item_id, token);

        if (!cancelled) {
          setState({ type: "ready", key, session, labels, candidates });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            type: "error",
            key,
            kind: isPlanRestrictionError(error) ? "planRestricted" : "unknown",
          });
        }
      }
    }

    void load(personId);

    return () => {
      cancelled = true;
    };
  }, [
    status,
    userId,
    personId,
    getIdToken,
    replace,
    selectedItemId,
    selectedItemName,
    selectedThemeName,
    attempt,
  ]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  async function handleSave() {
    if (
      savingRef.current ||
      goingBackRef.current ||
      visibleState.type !== "ready"
    ) {
      return;
    }
    const target = visibleState.key;
    const sessionId = visibleState.session.id;

    savingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      const token = await getIdToken();
      const result = await completeConversationSession(token, sessionId);
      // 画面を離れた・利用者や本人が変わった後の応答では、移動しない
      if (!mountedRef.current || viewKeyRef.current !== target) {
        return;
      }
      markCompleted(result.record_id);
      // 保存後は途中会話が削除されるため、戻る操作でこの画面へ戻さない
      replace(CONVERSATION_COMPLETE_PATH);
    } catch (error) {
      if (mountedRef.current && viewKeyRef.current === target) {
        setSaveError({ key: target, kind: classifySaveError(error) });
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setIsSaving(false);
      }
    }
  }

  // 「修正する」：stageをreviewへ戻して、UI-013へ進む
  async function handleEdit() {
    if (
      goingBackRef.current ||
      savingRef.current ||
      visibleState.type !== "ready"
    ) {
      return;
    }
    const target = visibleState.key;
    const sessionId = visibleState.session.id;

    goingBackRef.current = true;
    setIsGoingBack(true);
    setEditError(null);
    try {
      const token = await getIdToken();
      await updateConversationSessionStage(token, sessionId, "review");
      if (!mountedRef.current || viewKeyRef.current !== target) {
        return;
      }
      replace(CONVERSATION_REVIEW_PATH);
    } catch (error) {
      if (mountedRef.current && viewKeyRef.current === target) {
        setEditError({
          key: target,
          kind: isPlanRestrictionError(error) ? "planRestricted" : "unknown",
        });
      }
    } finally {
      goingBackRef.current = false;
      if (mountedRef.current) {
        setIsGoingBack(false);
      }
    }
  }

  // 「あとで再開する」：stageを変えず、APIも呼ばず、途中会話を保持したままホームへ戻る
  function handleLater() {
    push(HOME_PATH);
  }

  const currentSaveError =
    visibleState.type === "ready" && saveError?.key === visibleState.key
      ? saveError.kind
      : null;
  const currentEditError =
    visibleState.type === "ready" && editError?.key === visibleState.key
      ? editError.kind
      : null;
  const isBusy = isSaving || isGoingBack;
  // 再実行しても結果が変わらない失敗では、保存の操作を出さない
  const canSave = currentSaveError === null || currentSaveError === "unknown";
  const planRestricted =
    currentSaveError === "planRestricted" ||
    currentEditError === "planRestricted";

  return (
    <PageLayout className="gap-6">
      <h1 className="text-2xl font-semibold">最終確認</h1>

      {visibleState.type === "loading" && <LoadingState />}

      {visibleState.type === "error" && (
        <div className="flex flex-1 flex-col gap-3">
          <ErrorState
            title={
              visibleState.kind === "planRestricted"
                ? "現在、この方の会話を開けません"
                : "最終確認を開けませんでした"
            }
            message={
              visibleState.kind === "planRestricted"
                ? "ホームに戻り、ご利用状況をご確認ください。"
                : "通信環境を確認して、もう一度お試しください。"
            }
          />
          {/* エラー表示と、下のボタンの間の空いた場所に、砂時計のイラスト(飾り) */}
          <IllustrationSpace name="hourglass" />
          {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
          <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
            {visibleState.kind === "unknown" && (
              <Button onClick={handleRetry}>もう一度試す</Button>
            )}
            <Link href={HOME_PATH} className={linkClassName}>
              ホームへ戻る
            </Link>
          </div>
        </div>
      )}

      {visibleState.type === "unavailable" && (
        <div className="flex flex-col gap-3 sm:items-start">
          <ErrorState
            title="最終確認できる会話がありません"
            message="途中の会話が見つからないか、最終確認の段階ではありません。ホームから、もう一度ご確認ください。"
          />
          <Link href={HOME_PATH} className={linkClassName}>
            ホームへ戻る
          </Link>
        </div>
      )}

      {visibleState.type === "invalid" && (
        <div className="flex flex-col gap-3 sm:items-start">
          <ErrorState
            title="保存する内容を確認できませんでした"
            message="整理した内容に不足があるため、保存できません。ホームから、もう一度ご確認ください。"
          />
          <Button onClick={handleRetry}>もう一度試す</Button>
          <Link href={HOME_PATH} className={linkClassName}>
            ホームへ戻る
          </Link>
        </div>
      )}

      {visibleState.type === "ready" && (
        <>
          <p className="text-sm text-muted">
            保存する内容を確認してください。保存すると、記録として残ります。
          </p>

          <Confirmation
            session={visibleState.session}
            labels={visibleState.labels}
            candidates={visibleState.candidates}
          />

          {currentSaveError !== null && (
            <div className="flex flex-col gap-3 sm:items-start">
              <ErrorState
                title={SAVE_ERROR_MESSAGES[currentSaveError].title}
                message={SAVE_ERROR_MESSAGES[currentSaveError].message}
              />
              {currentSaveError === "invalidated" && (
                <Link href={RECORDS_PATH} className={linkClassName}>
                  記録一覧へ
                </Link>
              )}
            </div>
          )}

          {currentEditError !== null && (
            <ErrorState
              title={
                currentEditError === "planRestricted"
                  ? "現在、この方の会話を修正できません"
                  : "修正の画面へ戻れませんでした"
              }
              message={
                currentEditError === "planRestricted"
                  ? "ホームに戻り、ご利用状況をご確認ください。"
                  : "通信環境を確認して、もう一度お試しください。"
              }
            />
          )}

          {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる(mt-auto)。
              画面の下端にはくっつけず、上下に余白を取る(pt-12・pb-10) */}
          <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
            {canSave && !planRestricted && (
              <Button onClick={() => void handleSave()} disabled={isBusy}>
                {isSaving
                  ? "保存しています…"
                  : currentSaveError === "unknown"
                    ? "もう一度保存"
                    : "この内容で保存"}
              </Button>
            )}
            <button
              type="button"
              onClick={() => void handleEdit()}
              disabled={isBusy || planRestricted}
              className={secondaryButtonClassName}
            >
              {isGoingBack ? "移動しています…" : "修正する"}
            </button>
            <button
              type="button"
              onClick={handleLater}
              disabled={isBusy}
              className={secondaryButtonClassName}
            >
              あとで再開する
            </button>
          </div>
        </>
      )}
    </PageLayout>
  );
}

// 保存する内容。本人のことばと、あなたの気づきを、混同しない区分で表示する。
// 保存対象(include_in_record)に選んだ候補だけを、配列の順に表示する
function Confirmation({
  session,
  labels,
  candidates,
}: {
  session: ConversationSession;
  labels: SelectedLabels;
  candidates: DraftCandidate[];
}) {
  const included = candidates.filter(
    (candidate) => candidate.include_in_record,
  );
  const personWords = included.filter(
    (candidate) => candidate.category === "person_words",
  );
  const familyInsights = included.filter(
    (candidate) => candidate.category === "family_insight",
  );

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="confirmation-conversation-heading">
        <h2
          id="confirmation-conversation-heading"
          className="text-xl font-bold"
        >
          今回の会話
        </h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">テーマ</dt>
          <dd>{labels.theme}</dd>
          <dt className="text-muted">項目</dt>
          <dd>{labels.item}</dd>
        </dl>
        <p className="mt-3 text-sm font-semibold">振り返り原文</p>
        <p className="mt-1 whitespace-pre-wrap">{session.conversation_note}</p>
      </section>

      <AccentSection title="大切なことば">
        {personWords.length === 0 ? (
          <p className="text-sm text-muted">
            今回は「大切なことば」として保存する内容はありません。
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {personWords.map((candidate) => (
              <li key={candidate.draft_id}>
                <AccentCard tone="mustard">
                  <p className="text-lg font-bold">{candidate.text}</p>
                </AccentCard>
              </li>
            ))}
          </ul>
        )}
      </AccentSection>

      <AccentSection title="あなたの気づき">
        <p className="text-sm text-muted">
          ご本人のことばではなく、あなたが感じたこと・気づいたことです。
        </p>
        {familyInsights.length === 0 ? (
          <p className="text-sm text-muted">
            今回は「あなたの気づき」として保存する内容はありません。
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {familyInsights.map((candidate) => (
              <li key={candidate.draft_id}>
                <AccentCard tone="sage">
                  <p className="text-lg font-semibold">{candidate.text}</p>
                </AccentCard>
              </li>
            ))}
          </ul>
        )}
      </AccentSection>

      <section aria-labelledby="confirmation-suggestion-heading">
        <h2 id="confirmation-suggestion-heading" className="text-xl font-bold">
          AI会話提案
        </h2>
        <details className="mt-2 rounded-lg border border-border bg-surface px-4 py-3">
          <summary className="cursor-pointer font-semibold">
            会話提案を見る
          </summary>
          <div className="mt-3 flex flex-col gap-3 text-sm">
            <p className="text-muted">
              この会話の前に、AIが家族へ提示した参考情報です。ご本人の意思や、実際に質問した内容ではありません。この内容も、記録と一緒に保存されます。
            </p>
            <div>
              <h3 className="text-lg font-bold">おすすめの話しかけ方</h3>
              <p className="mt-1 whitespace-pre-wrap">
                {session.opening_phrase}
              </p>
            </div>
            {session.follow_up_phrases.length > 0 && (
              <div>
                <h3 className="text-lg font-bold">次の一歩</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {session.follow_up_phrases.map((phrase, index) => (
                    <li key={`${index}:${phrase}`}>{phrase}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
