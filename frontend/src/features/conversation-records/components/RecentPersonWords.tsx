"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Button, getButtonClassName } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import type { ConversationRecordSummary } from "@/types/api/conversation-records";

import { fetchConversationRecords } from "../api";
import { formatRecordedAt } from "../format";
import { RECORDS_PATH, recordDetailPath } from "../paths";

const linkClassName = getButtonClassName("secondary");

// key：どの利用者のどの本人についての結果か(「利用者ID:本人ID」)。
// いまの利用者・本人と一致するときだけ表示し、前の本人の記録を残さない。
// record：「大切なことば」を1件以上含む、最新の有効な記録(なければnull)
type RecentState =
  | { type: "loading" }
  | { type: "error"; key: string }
  | { type: "ready"; key: string; record: ConversationRecordSummary | null };

// UI-005 本人ホームの「最近の大切なことば」(画面設計6.5)。
// 家族の気づき・振り返り原文・AI会話提案は、ホームでは表示しない。
// 取得に失敗しても、ホームの他の操作(会話を始める等)を止めないよう、
// この部品の中だけでエラーを表示する
export function RecentPersonWords({ personId }: { personId: string }) {
  const { status, user, getIdToken } = useAuth();
  const userId = user?.uid ?? null;

  const [state, setState] = useState<RecentState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);

  const viewKey = userId !== null ? `${userId}:${personId}` : null;
  const visibleState: RecentState =
    state.type !== "loading" && state.key === viewKey
      ? state
      : { type: "loading" };

  useEffect(() => {
    if (status !== "signedIn" || userId === null) {
      return;
    }

    let cancelled = false;
    const key = `${userId}:${personId}`;

    async function run() {
      try {
        const token = await getIdToken();
        // 「大切なことば」を1件以上含む有効な記録のうち、最新の1件だけ取得する
        const records = await fetchConversationRecords(token, personId, {
          hasPersonWords: true,
          limit: 1,
        });
        if (!cancelled) {
          setState({ type: "ready", key, record: records[0] ?? null });
        }
      } catch {
        if (!cancelled) {
          setState({ type: "error", key });
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [status, userId, getIdToken, personId, attempt]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  // sort_orderが最も小さい1件が先頭(sort_orderは表示順で、重要度ではない)
  const word =
    visibleState.type === "ready"
      ? (visibleState.record?.person_words[0] ?? null)
      : null;

  return (
    <section
      aria-labelledby="recent-person-words-heading"
      className="flex flex-col gap-3 sm:items-start"
    >
      <h2 id="recent-person-words-heading" className="text-xl font-bold">
        最近の「大切なことば」
      </h2>

      {visibleState.type === "loading" && <LoadingState />}

      {visibleState.type === "error" && (
        <div className="flex flex-col gap-3 sm:items-start">
          <ErrorState
            title="最近の「大切なことば」を取得できませんでした"
            message="通信環境を確認して、もう一度お試しください。"
          />
          <Button onClick={handleRetry}>もう一度試す</Button>
        </div>
      )}

      {visibleState.type === "ready" &&
        (visibleState.record !== null && word !== null ? (
          <div className="w-full rounded-lg border border-border bg-surface p-4">
            <p className="text-sm text-muted">
              {formatRecordedAt(visibleState.record.created_at)}
            </p>
            <p className="mt-1 text-sm">{visibleState.record.theme.name}</p>
            <p className="mt-2 text-lg font-bold">{word}</p>
            <div className="mt-4">
              <Link
                href={recordDetailPath(visibleState.record.id)}
                aria-label={`${formatRecordedAt(visibleState.record.created_at)}の記録の詳細を見る`}
                className={`${linkClassName} w-full sm:w-auto`}
              >
                詳細を見る
              </Link>
            </div>
          </div>
        ) : (
          // 取得結果が0件でも、家族の気づきのみ・原文のみの記録は存在しうるため、
          // 「記録が1件もない」と誤解させない表現にする
          <EmptyState
            title="表示できる最近の「大切なことば」がまだありません"
            message="「大切なことば」を含む会話を保存すると、ここに表示されます。"
          />
        ))}

      {/* 取得の成否にかかわらず、記録一覧へ進めるようにする */}
      <Link href={RECORDS_PATH} className={linkClassName}>
        記録一覧を見る
      </Link>
    </section>
  );
}
