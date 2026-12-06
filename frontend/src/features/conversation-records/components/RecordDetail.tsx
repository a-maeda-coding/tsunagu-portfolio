"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { AccentCard, AccentSection } from "@/components/ui/AccentCard";
import { Button, getButtonClassName } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { ApiError } from "@/lib/api-client";
import type {
  AcpRecordEntry,
  ConversationRecordDetail,
} from "@/types/api/conversation-records";

import { fetchConversationRecord, invalidateConversationRecord } from "../api";
import { formatRecordedAt } from "../format";
import { RECORDS_PATH } from "../paths";

const linkClassName = getButtonClassName("secondary");

// key：どの利用者・どの本人・どの記録についての結果か(「利用者ID:本人ID:記録ID」)。
// いまの利用者・本人・記録と一致するときだけ表示し、前の記録の内容を残さない。
// unavailable：記録が存在しない・取消済み(404)、他の利用者の記録(403)、
// または選択中の本人の記録ではない場合
type DetailState =
  | { type: "loading" }
  | { type: "error"; key: string }
  | { type: "unavailable"; key: string }
  | { type: "ready"; key: string; detail: ConversationRecordDetail };

// 取消の確認文(画面設計6.17)。利用対象外になる場所を読み分けられるよう、
// 導入文と箇条書きに分ける。復帰できないと断定する表現や、物理削除・
// 永久削除を意味する表現は使わない
const CANCEL_CONFIRM_MESSAGE =
  "取り消すと、この記録は次の場所で使われなくなります。";
const CANCEL_CONFIRM_ITEMS = [
  "記録一覧に表示されなくなります",
  "ホームの「最近の大切なことば」に表示されなくなります",
  "過去の「大切なことば」として、次の会話の参考に使われなくなります",
] as const;

// 取消の通信結果が分からないときは、取消済みとも未取消とも断定しない。
// 取消APIは再送しても成功になるため、同じ操作を繰り返してよい
const CANCEL_UNKNOWN_MESSAGE =
  "この記録の取消が完了したかどうか、確認できませんでした。通信環境を確認して、もう一度お試しください。同じ操作を繰り返しても問題ありません。";

// 記録が存在しない・取消済み・他の利用者の記録・選択中の本人の記録ではない、
// のどの場合にも当てはまるよう、理由を断定しない
const UNAVAILABLE_MESSAGE = "記録一覧から、もう一度ご確認ください。";

// UI-017 記録詳細(画面設計6.17)。
// 表示順は重要度ではなく、確認しやすい順:大切なことば → あなたの気づき →
// 振り返り原文 → 今回の会話情報 → 当時のAI会話提案
export function RecordDetail({ recordId }: { recordId: string }) {
  const { replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const selectedPersonId = useSelectedPerson();
  const userId = user?.uid ?? null;

  const [state, setState] = useState<DetailState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);
  // 確認ダイアログ・取消失敗の表示が、どの表示(key)に対するものか。
  // 表示対象が切り替わったときは、下で破棄する
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [cancelFailedKey, setCancelFailedKey] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const cancellingRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const viewKey =
    userId !== null && selectedPersonId !== null
      ? `${userId}:${selectedPersonId}:${recordId}`
      : null;
  const viewKeyRef = useRef(viewKey);
  useEffect(() => {
    viewKeyRef.current = viewKey;
  }, [viewKey]);

  // 表示対象(利用者・本人・記録)が変わったら、取消確認・取消失敗の案内を破棄する。
  // 照合だけで隠すと、元の対象へ戻ったときに、前の状態が再表示されてしまう
  const [prevViewKey, setPrevViewKey] = useState(viewKey);
  if (prevViewKey !== viewKey) {
    setPrevViewKey(viewKey);
    setConfirmKey(null);
    setCancelFailedKey(null);
  }

  const currentState: DetailState =
    state.type !== "loading" && state.key === viewKey
      ? state
      : { type: "loading" };
  // 取得した記録が、選択中の本人のものでなければ、本文も取消操作も表示しない
  const visibleState: DetailState =
    currentState.type === "ready" &&
    currentState.detail.person_id !== selectedPersonId
      ? { type: "unavailable", key: currentState.key }
      : currentState;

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
    const key = `${userId}:${selectedPersonId}:${recordId}`;

    async function run() {
      try {
        const token = await getIdToken();
        const detail = await fetchConversationRecord(token, recordId);
        if (!cancelled) {
          setState({ type: "ready", key, detail });
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        // 存在しない・取消済み(404)、他の利用者の記録(403)は、再試行しても変わらない
        if (
          error instanceof ApiError &&
          (error.status === 404 || error.status === 403)
        ) {
          setState({ type: "unavailable", key });
        } else {
          setState({ type: "error", key });
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [
    status,
    userId,
    getIdToken,
    selectedPersonId,
    recordId,
    replace,
    attempt,
  ]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  function handleOpenCancel() {
    if (visibleState.type !== "ready") {
      return;
    }
    setCancelFailedKey(null);
    setConfirmKey(visibleState.key);
  }

  async function handleConfirmCancel() {
    if (cancellingRef.current || visibleState.type !== "ready") {
      return;
    }
    const target = visibleState.key;

    cancellingRef.current = true;
    setIsCancelling(true);
    try {
      const token = await getIdToken();
      await invalidateConversationRecord(token, recordId);
      // 画面を離れた・利用者や記録が変わった後の応答では、移動しない
      if (!mountedRef.current || viewKeyRef.current !== target) {
        return;
      }
      setConfirmKey(null);
      // 取消済みの詳細に留まらず、一覧へ戻る(戻る操作で取消済みの詳細へ戻さない)
      replace(RECORDS_PATH);
    } catch {
      if (mountedRef.current && viewKeyRef.current === target) {
        setConfirmKey(null);
        setCancelFailedKey(target);
      }
    } finally {
      cancellingRef.current = false;
      if (mountedRef.current) {
        setIsCancelling(false);
      }
    }
  }

  return (
    <PageLayout className="gap-6">
      <div>
        <Link href={RECORDS_PATH} className={linkClassName}>
          記録一覧へ
        </Link>
      </div>

      <h1 className="text-2xl font-semibold">記録の詳細</h1>

      {visibleState.type === "loading" && <LoadingState />}

      {visibleState.type === "unavailable" && (
        <ErrorState
          title="この記録は表示できません"
          message={UNAVAILABLE_MESSAGE}
        />
      )}

      {visibleState.type === "error" && (
        <div className="flex flex-col gap-3 sm:items-start">
          <ErrorState
            title="記録を取得できませんでした"
            message="通信環境を確認して、もう一度お試しください。"
          />
          <Button onClick={handleRetry}>もう一度試す</Button>
        </div>
      )}

      {visibleState.type === "ready" && (
        <>
          <RecordBody detail={visibleState.detail} />

          <section
            aria-labelledby="record-cancel-heading"
            className="flex flex-col gap-3 sm:items-start border-t border-border pt-6"
          >
            <h2 id="record-cancel-heading" className="text-xl font-bold">
              この記録の取消
            </h2>
            {cancelFailedKey === visibleState.key && (
              <ErrorState
                title="取消の結果を確認できませんでした"
                message={CANCEL_UNKNOWN_MESSAGE}
              />
            )}
            <button
              type="button"
              onClick={handleOpenCancel}
              className="inline-flex min-h-14 items-center justify-center rounded-lg border-2 border-error bg-surface px-6 py-3 text-lg font-bold text-error transition-colors hover:bg-error-background"
            >
              この記録を取り消す
            </button>
          </section>

          <ConfirmDialog
            open={confirmKey === visibleState.key}
            title="この会話記録を取り消しますか？"
            message={CANCEL_CONFIRM_MESSAGE}
            items={CANCEL_CONFIRM_ITEMS}
            confirmLabel="記録を取り消す"
            cancelLabel="キャンセル"
            confirmVariant="danger"
            busy={isCancelling}
            onConfirm={() => void handleConfirmCancel()}
            onCancel={() => setConfirmKey(null)}
          />
        </>
      )}
    </PageLayout>
  );
}

function bySortOrder(entries: AcpRecordEntry[]): AcpRecordEntry[] {
  return [...entries].sort((a, b) => a.sort_order - b.sort_order);
}

// 記録の中身。本人のことば・家族の気づき・原文・AI提案を、混同しない区分で表示する
function RecordBody({ detail }: { detail: ConversationRecordDetail }) {
  const personWords = bySortOrder(detail.person_words);
  const familyInsights = bySortOrder(detail.family_insights);
  const { opening_phrase, follow_up_phrases } = detail.conversation_suggestion;

  return (
    <div className="flex flex-col gap-6">
      {/* 保存前の最終確認(UI-014)と同じ、カードの表示にそろえる */}
      <AccentSection title="大切なことば">
        {personWords.length === 0 ? (
          <p className="text-sm text-muted">
            大切なことばは記録されていません。
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {personWords.map((entry) => (
              <li key={entry.id}>
                <AccentCard tone="mustard">
                  <p className="text-lg font-bold">{entry.text}</p>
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
            あなたの気づきは記録されていません。
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {familyInsights.map((entry) => (
              <li key={entry.id}>
                <AccentCard tone="sage">
                  <p className="text-lg font-semibold">{entry.text}</p>
                </AccentCard>
              </li>
            ))}
          </ul>
        )}
      </AccentSection>

      <section aria-labelledby="record-note-heading">
        <h2 id="record-note-heading" className="text-xl font-bold">
          振り返り原文
        </h2>
        <p className="mt-2 whitespace-pre-wrap">{detail.conversation_note}</p>
      </section>

      <section aria-labelledby="record-info-heading">
        <h2 id="record-info-heading" className="text-xl font-bold">
          今回の会話情報
        </h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">テーマ</dt>
          <dd>{detail.theme.name}</dd>
          <dt className="text-muted">項目</dt>
          <dd>{detail.selected_item.name}</dd>
          <dt className="text-muted">記録日時</dt>
          <dd>{formatRecordedAt(detail.created_at)}</dd>
        </dl>
      </section>

      <section aria-labelledby="record-suggestion-heading">
        <h2 id="record-suggestion-heading" className="text-xl font-bold">
          当時のAI会話提案
        </h2>
        <details className="mt-2 rounded-lg border border-border bg-surface px-4 py-3">
          <summary className="cursor-pointer font-semibold">
            当時の会話提案を見る
          </summary>
          <div className="mt-3 flex flex-col gap-3 text-sm">
            <p className="text-muted">
              この会話の前に、AIが家族へ提示した参考情報です。ご本人の意思や、実際に質問した内容ではありません。
            </p>
            <div>
              <h3 className="text-lg font-bold">おすすめの話しかけ方</h3>
              <p className="mt-1 whitespace-pre-wrap">{opening_phrase}</p>
            </div>
            {follow_up_phrases.length > 0 && (
              <div>
                <h3 className="text-lg font-bold">次の一歩</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {follow_up_phrases.map((phrase, index) => (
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
