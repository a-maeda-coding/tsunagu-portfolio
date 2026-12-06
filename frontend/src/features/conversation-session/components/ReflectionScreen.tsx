"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { PageLayout } from "@/components/layout/PageLayout";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  getAcpThemeItems,
  getAcpThemes,
  useConversationPreparation,
} from "@/features/conversation-preparation";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { HOME_PATH } from "@/features/persons/paths";
import { ApiError } from "@/lib/api-client";
import {
  fetchConversationSession,
  fetchConversationSessionSummary,
  organizeConversationSession,
} from "../api";
import { useReflectionAutosave } from "../hooks/useReflectionAutosave";
import { CONVERSATION_REVIEW_PATH } from "../paths";
import {
  takePendingReflection,
  type ReflectionSession,
} from "../pending-reflection";

type SelectedLabels = { theme: string; item: string };
type ReflectionState =
  | { type: "loading" }
  | { type: "error"; key: string; kind: "unknown" | "planRestricted" }
  | {
      type: "ready";
      key: string;
      session: ReflectionSession;
      labels: SelectedLabels;
    };

function isPlanRestrictionError(error: unknown): error is ApiError & {
  code: "FREE_PERSON_SELECTION_REQUIRED" | "FAMILY_PLAN_REQUIRED";
} {
  return (
    error instanceof ApiError &&
    (error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
      error.code === "FAMILY_PLAN_REQUIRED")
  );
}

// 通常遷移では#67の選択を使う。再開・再読込では選択Contextが消えるため、
// 既存の固定マスタAPIからselected_item_idに対応する表示名を復元する。
async function findSelectedLabels(
  selectedItemId: number,
  token: string,
): Promise<SelectedLabels> {
  const { themes } = await getAcpThemes(token);
  const groups = await Promise.all(
    themes.map((theme) => getAcpThemeItems(theme.id, token)),
  );
  for (const group of groups) {
    const item = group.items.find(
      (candidate) => candidate.id === selectedItemId,
    );
    if (item) {
      return { theme: group.theme.name, item: item.name };
    }
  }
  throw new Error("SELECTED_ITEM_NOT_FOUND");
}

// UI-012。通常遷移では提案を引き継ぎ、再開時はGETで取得する。
// 本人が変わったときは前の内容を表示しない。
export function ReflectionScreen() {
  const { replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const personId = useSelectedPerson();
  const { selection } = useConversationPreparation();
  const [pendingSession] = useState(takePendingReflection);
  const [state, setState] = useState<ReflectionState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  const key = user && personId ? `${user.uid}:${personId}` : null;
  const visibleState: ReflectionState =
    state.type !== "loading" && state.key === key ? state : { type: "loading" };

  const selectedThemeName = selection.theme?.name ?? null;
  const selectedItemName = selection.item?.name ?? null;
  const selectedItemId = selection.item?.id ?? null;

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
        const session =
          pendingSession?.person_id === id &&
          pendingSession.current_stage === "reflection"
            ? pendingSession
            : await fetchConversationSession(token, id);
        if (!session || session.current_stage !== "reflection") {
          throw new Error("REFLECTION_SESSION_NOT_FOUND");
        }
        const labels: SelectedLabels =
          selectedItemId === session.selected_item_id &&
          selectedThemeName !== null &&
          selectedItemName !== null
            ? { theme: selectedThemeName, item: selectedItemName }
            : await findSelectedLabels(session.selected_item_id, token);

        if (!cancelled) {
          setState({ type: "ready", key: requestKey, session, labels });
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
  }, [
    status,
    user,
    personId,
    getIdToken,
    replace,
    selectedItemId,
    selectedItemName,
    selectedThemeName,
    pendingSession,
    attempt,
  ]);

  return (
    <PageLayout className="gap-6">
      {visibleState.type === "loading" && <LoadingState />}
      {visibleState.type === "error" && (
        <div className="flex flex-1 flex-col gap-4">
          <ErrorState
            title={
              visibleState.kind === "planRestricted"
                ? "現在、この方の会話を開けません"
                : "振り返りを開けませんでした"
            }
            message={
              visibleState.kind === "planRestricted"
                ? "ホームに戻り、ご利用状況をご確認ください。"
                : "通信環境や途中の会話を確認して、もう一度お試しください。"
            }
          />
          {/* エラー表示と、下のボタンの間の空いた場所に、砂時計のイラスト(飾り) */}
          <IllustrationSpace name="hourglass" />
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
        <ReflectionEditor
          key={visibleState.session.id}
          session={visibleState.session}
          labels={visibleState.labels}
          getIdToken={getIdToken}
        />
      )}
    </PageLayout>
  );
}

function ReflectionEditor({
  session,
  labels,
  getIdToken,
}: {
  session: ReflectionSession;
  labels: SelectedLabels;
  getIdToken: () => Promise<string>;
}) {
  const { push } = useRouter();
  const {
    note,
    updateNote,
    flush,
    saveStatus,
    hasUnsavedChanges,
    blockedReason,
    discard,
    beginOrganizing,
    endOrganizing,
    completeOrganizing,
    getLatestNote,
    blockNoteConflict,
    blockPlanRestriction,
  } = useReflectionAutosave(session.id, session.conversation_note, getIdToken);
  const [leaveFailed, setLeaveFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [organizeCompleted, setOrganizeCompleted] = useState(false);
  const organizingRef = useRef(false);
  const [organizeUncertain, setOrganizeUncertain] = useState(false);
  const [noteConflict, setNoteConflict] = useState(false);
  const [aiProcessingPending, setAiProcessingPending] = useState(false);
  const [checkingOrganizeStatus, setCheckingOrganizeStatus] = useState(false);
  const [organizeError, setOrganizeError] = useState<string | null>(null);
  const [retryAfterUntil, setRetryAfterUntil] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const mounted = useRef(true);
  const count = Array.from(note).length;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (retryAfterUntil === null) {
      return;
    }

    const remaining = retryAfterUntil - Date.now();

    const timer = window.setTimeout(
      () => {
        setCurrentTime(Date.now());
      },
      Math.max(0, remaining),
    );

    return () => window.clearTimeout(timer);
  }, [retryAfterUntil]);
  const isRateLimited =
    retryAfterUntil !== null && currentTime < retryAfterUntil;

  function canOrganize() {
    return (
      !organizingRef.current &&
      !organizeCompleted &&
      !organizeUncertain &&
      !leaving &&
      blockedReason === null &&
      note.trim().length > 0 &&
      count <= 800
    );
  }

  async function handleOrganize() {
    if (!canOrganize()) {
      return;
    }

    let organizeSucceeded = false;
    organizingRef.current = true;
    setOrganizing(true);
    setOrganizeError(null);

    try {
      const ready = await beginOrganizing();

      if (!ready || !mounted.current) {
        return;
      }

      const latestNote = getLatestNote();

      if (!latestNote.trim() || Array.from(latestNote).length > 800) {
        setOrganizeError("1〜800文字以内で入力してください。");
        return;
      }

      const token = await getIdToken();

      const result = await organizeConversationSession(token, session.id, {
        conversation_note: latestNote,
      });

      if (!mounted.current) {
        return;
      }

      if (result.current_stage !== "review") {
        setOrganizeError("整理結果を確認できませんでした。");
        return;
      }

      organizeSucceeded = true;
      completeOrganizing();
      setOrganizeCompleted(true);

      push(CONVERSATION_REVIEW_PATH);
    } catch (error) {
      if (!mounted.current) {
        return;
      }

      if (isPlanRestrictionError(error)) {
        blockPlanRestriction(error);
        setOrganizeError(null);
        setOrganizeUncertain(false);
        return;
      }

      // 応答を受信できなかった場合や409では、summaryで利用可否と段階を確認する。
      const shouldConfirm =
        error instanceof ApiError &&
        (error.status === 0 || error.status === 409);

      if (shouldConfirm) {
        setOrganizeUncertain(true);

        if (
          error instanceof ApiError &&
          error.code === "CONVERSATION_NOTE_CHANGED"
        ) {
          setNoteConflict(true);
          blockNoteConflict();
        }
      }

      if (shouldConfirm) {
        try {
          const token = await getIdToken();
          const summary = await fetchConversationSessionSummary(
            token,
            session.person_id,
          );

          if (!mounted.current) {
            return;
          }

          if (summary.recording_access !== "allowed") {
            blockPlanRestriction(new Error("PLAN_RESTRICTED"));
            setOrganizeError(null);
            setOrganizeUncertain(false);
            return;
          }

          if (
            summary.session_id === session.id &&
            summary.current_stage === "review"
          ) {
            organizeSucceeded = true;
            completeOrganizing();
            setOrganizeCompleted(true);
            push(CONVERSATION_REVIEW_PATH);
            return;
          }

          if (
            summary.session_id === session.id &&
            summary.current_stage === "reflection"
          ) {
            if (
              error instanceof ApiError &&
              error.code === "CONVERSATION_NOTE_CHANGED"
            ) {
              setNoteConflict(true);
              setOrganizeError(
                "別の画面で会話の内容が更新されています。古い内容で上書きしないよう、ページを再読み込みして最新の内容を確認してください。",
              );
              return;
            }

            if (error instanceof ApiError && error.code === "AI_PROCESSING") {
              setAiProcessingPending(true);
              setOrganizeError(
                "別の画面などでAI整理が進行中です。しばらく待ってから「整理状況を確認する」を押してください。",
              );
              return;
            }

            setOrganizeUncertain(false);
            setOrganizeError(
              "AI整理はまだ完了していません。必要に応じてもう一度実行してください。",
            );
            return;
          }
        } catch {
          // summaryによる確認に失敗した場合は、元のエラーを表示する。
        }
      }

      if (error instanceof ApiError) {
        if (error.status === 409) {
          if (error.code === "AI_PROCESSING") {
            setOrganizeError(
              "AI整理が実行中の可能性があります。しばらく待ってから状態を確認してください。",
            );
          } else if (error.code === "CONVERSATION_NOTE_CHANGED") {
            setOrganizeError(
              "会話の内容が更新されました。入力は保持されています。最新の状態を確認してください。",
            );
          } else if (error.code === "INVALID_STAGE") {
            setOrganizeError(
              "会話の進行状況が変わっています。最新の状態を確認してください。",
            );
          } else {
            setOrganizeError(
              "会話の状態を確認できませんでした。入力は保持されています。",
            );
          }
        } else if (error.status === 0) {
          setOrganizeError(
            "通信が途切れました。整理が完了している可能性があります。状態を確認してください。",
          );
        } else if (error.status === 429) {
          const waitSeconds = error.retryAfter;

          if (waitSeconds !== null && waitSeconds > 0) {
            setCurrentTime(Date.now());
            setRetryAfterUntil(Date.now() + waitSeconds * 1000);
            setOrganizeError(
              `リクエスト回数の上限に達しました。約${Math.ceil(waitSeconds)}秒待ってから、もう一度実行してください。入力は保持されています。`,
            );
          } else {
            setOrganizeError(
              "リクエスト回数の上限に達しました。時間をおいて再試行してください。入力は保持されています。",
            );
          }
        } else {
          setOrganizeError(
            "AIで整理できませんでした。入力は保持されています。",
          );
        }
      } else {
        setOrganizeError("AIで整理できませんでした。入力は保持されています。");
      }
    } finally {
      if (!organizeSucceeded) {
        endOrganizing();
        organizingRef.current = false;
      }

      if (mounted.current) {
        setOrganizing(false);
      }
    }
  }

  async function handleCheckOrganizeStatus() {
    if (checkingOrganizeStatus || organizeCompleted) {
      return;
    }

    setCheckingOrganizeStatus(true);

    try {
      const token = await getIdToken();
      const summary = await fetchConversationSessionSummary(
        token,
        session.person_id,
      );

      if (!mounted.current) {
        return;
      }

      if (summary.recording_access !== "allowed") {
        blockPlanRestriction(new Error("PLAN_RESTRICTED"));
        setOrganizeError(null);
        setOrganizeUncertain(false);
      } else if (
        summary.session_id === session.id &&
        summary.current_stage === "review"
      ) {
        completeOrganizing();
        setOrganizeCompleted(true);
        setOrganizeError(null);
        setOrganizeUncertain(false);
        push(CONVERSATION_REVIEW_PATH);
      } else if (
        summary.session_id === session.id &&
        summary.current_stage === "reflection"
      ) {
        if (noteConflict) {
          setOrganizeError(
            "別の画面で会話の内容が更新されています。ページを再読み込みして最新の内容を確認してください。",
          );
          return;
        }

        if (aiProcessingPending) {
          setAiProcessingPending(false);
        }

        setOrganizeUncertain(false);
        setOrganizeError(
          "AI整理はまだ完了していません。必要に応じてもう一度実行してください。",
        );

        setOrganizeUncertain(false);
        setOrganizeError(
          "AI整理はまだ完了していません。必要に応じてもう一度実行してください。",
        );
      } else {
        setOrganizeError(
          "整理完了を確認できませんでした。処理中の可能性があるため、時間をおいて再確認してください。",
        );
      }
    } catch (error) {
      if (mounted.current) {
        if (isPlanRestrictionError(error)) {
          blockPlanRestriction(error);
          setOrganizeError(null);
          setOrganizeUncertain(false);
        } else {
          setOrganizeError(
            "整理状況を確認できませんでした。通信環境を確認して、もう一度お試しください。",
          );
        }
      }
    } finally {
      if (mounted.current) {
        setCheckingOrganizeStatus(false);
      }
    }
  }

  async function handleContinueLater() {
    if (leaving) {
      return;
    }
    if (blockedReason !== null) {
      if (blockedReason === "planRestricted" && !hasUnsavedChanges) {
        discard();
        push(HOME_PATH);
      } else {
        setConfirmDiscard(true);
      }
      return;
    }
    setLeaving(true);
    setLeaveFailed(false);
    try {
      const saved = await flush();
      if (saved && mounted.current) {
        push(HOME_PATH);
      }
    } catch {
      // 原文は画面に残す。保存済み内容で離脱する場合だけ明示確認する。
      if (mounted.current) {
        setLeaveFailed(true);
        setLeaving(false);
      }
    }
  }

  return (
    <div className="flex max-w-3xl flex-1 flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">会話を振り返る</h1>
        <p className="mt-2 text-sm text-muted">
          実際に話したことや、あなたが気づいたことを自由に書いてください。
        </p>
      </div>

      <p className="text-sm text-muted">
        今回のテーマ：{labels.theme}／{labels.item}
      </p>

      <div className="flex flex-col gap-2">
        <label htmlFor="conversation-note" className="font-semibold">
          会話の振り返り
        </label>
        <textarea
          id="conversation-note"
          value={note}
          onChange={(event) => {
            updateNote(event.target.value);
            setLeaveFailed(false);
          }}
          disabled={organizing || organizeCompleted}
          rows={7}
          className="w-full rounded-lg border border-accent-border bg-surface px-4 py-3 text-foreground"
        />
        <p className="text-right text-sm text-muted">{count} / 800文字</p>
        {count > 800 && (
          <p role="alert" className="text-sm text-error">
            800文字以内で入力してください。
          </p>
        )}
        <div aria-live="polite" className="text-sm text-muted">
          {saveStatus === "saving" && "保存中です…"}
          {saveStatus !== "saving" &&
            hasUnsavedChanges &&
            (blockedReason === "planRestricted"
              ? "保存できていない入力があります"
              : "未保存の変更があります")}
          {saveStatus === "saved" &&
            !hasUnsavedChanges &&
            "途中まで保存しました"}
        </div>
        {blockedReason !== null && (
          <ErrorState
            title={
              blockedReason === "planRestricted"
                ? "現在、この方の会話を保存できません"
                : blockedReason === "notFound"
                  ? "この会話が見つかりません"
                  : blockedReason === "noteChanged"
                    ? "別の画面で会話の内容が更新されました"
                    : "会話の状態が変わっています"
            }
            message={
              blockedReason === "planRestricted"
                ? hasUnsavedChanges
                  ? "入力はこの画面を開いている間だけ残り、画面を離れると失われます。必要な場合は、離れる前に入力内容を控えてください。ホームに戻り、ご利用状況をご確認ください。"
                  : "ホームに戻り、ご利用状況をご確認ください。"
                : "この画面からは保存できません。入力はこの画面に残っています。ホームに戻って現在の状態をご確認ください。"
            }
          />
        )}
        {saveStatus === "error" &&
          blockedReason === null &&
          !leaveFailed &&
          count <= 800 && (
            <div className="flex flex-col items-start gap-2">
              <ErrorState
                title="保存できませんでした"
                message="入力はこの画面に残っています。通信環境を確認して再保存してください。"
              />
              <Button
                disabled={organizing || organizeCompleted}
                onClick={() => void flush().catch(() => {})}
              >
                再保存する
              </Button>
            </div>
          )}
      </div>

      <details className="rounded-lg border border-border bg-surface px-4 py-3">
        <summary className="cursor-pointer font-semibold">
          会話提案を確認する
        </summary>
        <div className="mt-4 flex flex-col gap-4 text-sm">
          <p>
            会話を思い出すための参考です。提案どおりに話していなくても大丈夫です。実際に話した内容は、振り返り欄に書いてください。
          </p>
          <div>
            <h2 className="text-xl font-bold">おすすめの話しかけ方</h2>
            <p className="mt-1 whitespace-pre-wrap">{session.opening_phrase}</p>
          </div>
          {session.follow_up_phrases.length > 0 && (
            <div>
              <h2 className="text-xl font-bold">次の一歩</h2>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {session.follow_up_phrases.map((phrase, index) => (
                  <li key={`${index}:${phrase}`}>{phrase}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>

      {leaveFailed && blockedReason === null && (
        <div className="flex flex-col gap-3 sm:items-start">
          <ErrorState
            title="保存できませんでした"
            message="入力はこの画面に残っています。保存済みの内容でホームへ戻ると、未保存の変更は失われます。"
          />
          <div className="flex flex-col gap-3">
            <Button onClick={() => setLeaveFailed(false)}>編集を続ける</Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmDiscard(true)}
            >
              保存されているところまででホームへ戻る
            </Button>
          </div>
        </div>
      )}

      {organizeError && (
        <ErrorState title="AIで整理できませんでした" message={organizeError} />
      )}

      {organizeUncertain && !organizeCompleted && (
        <Button
          onClick={() => void handleCheckOrganizeStatus()}
          disabled={checkingOrganizeStatus || organizing}
        >
          {checkingOrganizeStatus ? "整理状況を確認中…" : "整理状況を確認する"}
        </Button>
      )}

      {/* 片手で押しやすいよう、ボタンは画面の下のほうに寄せ、主要操作を上にする */}
      <div className="mt-auto flex flex-col gap-3 pt-8 pb-10 sm:items-start">
        <Button
          onClick={() => void handleOrganize()}
          disabled={
            organizing ||
            organizeCompleted ||
            organizeUncertain ||
            isRateLimited ||
            leaving ||
            blockedReason !== null ||
            note.trim().length === 0 ||
            count > 800
          }
        >
          {organizeCompleted
            ? "AI整理が完了しました"
            : organizing
              ? "AIで整理中…"
              : "AIで整理する"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void handleContinueLater()}
          disabled={leaving || organizing || organizeCompleted}
        >
          {blockedReason === null ? "あとで再開する" : "ホームへ戻る"}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        title={
          blockedReason === "planRestricted"
            ? "このままホームへ戻りますか？"
            : "未保存の変更を破棄しますか？"
        }
        message={
          blockedReason === null
            ? "保存済みの内容は残りますが、この画面でまだ保存できていない入力は失われます。"
            : blockedReason === "planRestricted"
              ? "この画面で入力した内容は保存されていません。ホームへ戻ると失われます。"
              : "この画面の未保存の変更は失われます。ホームで会話の状態をご確認ください。"
        }
        confirmLabel={
          blockedReason === null
            ? "保存済みの内容で戻る"
            : blockedReason === "planRestricted"
              ? "ホームへ戻る"
              : "変更を破棄してホームへ戻る"
        }
        cancelLabel={
          blockedReason === "planRestricted" ? "入力を続ける" : "キャンセル"
        }
        onConfirm={() => {
          discard();
          push(HOME_PATH);
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
    </div>
  );
}
