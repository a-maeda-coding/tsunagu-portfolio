"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PageLayout } from "@/components/layout/PageLayout";
import { Button, getButtonClassName } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { getAcpThemes } from "@/features/conversation-preparation";
import { useSelectedPerson } from "@/features/persons/components/SelectedPersonProvider";
import { buildEntryPath } from "@/features/persons/entry-return";
import { HOME_PATH } from "@/features/persons/paths";
import type { AcpTheme } from "@/types/api/acp-masters";
import type { ConversationRecordSummary } from "@/types/api/conversation-records";

import { fetchConversationRecords } from "../api";
import { formatRecordedAt } from "../format";
import { RECORDS_PATH, recordDetailPath } from "../paths";

// 一覧で「大切なことば」を先頭から何件まで表示するか。
// 複数件の表示は、一覧として読みやすい範囲でFrontendが整理する(画面設計6.16)。
// sort_orderは表示順であり、重要度ではない
const MAX_WORDS_IN_LIST = 2;

const linkClassName = getButtonClassName("secondary");

// key：どの利用者のどの本人についての結果か(「利用者ID:本人ID」)。
// いまの利用者・本人と一致するときだけ表示し、前の本人の記録を残さない
type ListState =
  | { type: "loading" }
  | { type: "error"; key: string }
  | {
      type: "ready";
      key: string;
      records: ConversationRecordSummary[];
      themes: AcpTheme[];
      selectedThemeId: number | null;
    };

// UI-016 記録一覧(画面設計6.16)。
// 選択中の本人の有効な正式記録を、新しい順に表示する(並びはAPIの順のまま)
export function RecordList() {
  const { replace } = useRouter();
  const { status, user, getIdToken } = useAuth();
  const selectedPersonId = useSelectedPerson();
  const userId = user?.uid ?? null;

  const [state, setState] = useState<ListState>({ type: "loading" });
  const [attempt, setAttempt] = useState(0);

  const viewKey =
    userId !== null && selectedPersonId !== null
      ? `${userId}:${selectedPersonId}`
      : null;
  const visibleState: ListState =
    state.type !== "loading" && state.key === viewKey
      ? state
      : { type: "loading" };

  useEffect(() => {
    if (status === "signedOut") {
      replace("/login");
      return;
    }
    if (status !== "signedIn" || userId === null) {
      return;
    }
    // 再読み込みなどで選択が失われている場合は、入口で本人を復元し直し、
    // 記録一覧へ戻す(画面設計6.3・6.15)
    if (selectedPersonId === null) {
      replace(buildEntryPath(RECORDS_PATH));
      return;
    }

    let cancelled = false;
    const key = `${userId}:${selectedPersonId}`;

    async function run(personId: string) {
      try {
        const token = await getIdToken();
        const [records, themesResponse] = await Promise.all([
          fetchConversationRecords(token, personId),
          getAcpThemes(token),
        ]);
        if (!cancelled) {
          setState({
            type: "ready",
            key,
            records,
            themes: themesResponse.themes,
            selectedThemeId: null,
          });
        }
      } catch {
        if (!cancelled) {
          setState({ type: "error", key });
        }
      }
    }

    void run(selectedPersonId);

    return () => {
      cancelled = true;
    };
  }, [status, userId, getIdToken, selectedPersonId, replace, attempt]);

  function handleRetry() {
    setState({ type: "loading" });
    setAttempt((current) => current + 1);
  }

  function handleThemeChange(value: string) {
    setState((current) => {
      if (current.type !== "ready" || current.key !== viewKey) {
        return current;
      }
      return {
        ...current,
        selectedThemeId: value === "all" ? null : Number(value),
      };
    });
  }

  return (
    <PageLayout className="gap-6">
      <h1 className="text-2xl font-semibold">これまでの記録</h1>

      {visibleState.type === "loading" && <LoadingState />}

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
        <RecordListContent
          state={visibleState}
          onThemeChange={handleThemeChange}
        />
      )}

      {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
      <div className="mt-auto pt-6 pb-10">
        <Link href={HOME_PATH} className={`${linkClassName} w-full sm:w-auto`}>
          ホームへ戻る
        </Link>
      </div>
    </PageLayout>
  );
}

function RecordListContent({
  state,
  onThemeChange,
}: {
  state: Extract<ListState, { type: "ready" }>;
  onThemeChange: (value: string) => void;
}) {
  const filteredRecords =
    state.selectedThemeId === null
      ? state.records
      : state.records.filter(
          (record) => record.theme.id === state.selectedThemeId,
        );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="record-theme-filter" className="font-semibold">
          テーマで絞り込む
        </label>
        <select
          id="record-theme-filter"
          value={state.selectedThemeId ?? "all"}
          onChange={(event) => onThemeChange(event.target.value)}
          className="min-h-12 rounded-lg border border-accent-border bg-surface px-3 py-2 text-foreground"
        >
          <option value="all">すべて</option>
          {state.themes.map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.name}
            </option>
          ))}
        </select>
      </div>

      {state.records.length === 0 ? (
        <EmptyState
          title="まだ記録がありません"
          message="会話を保存すると、ここに記録が並びます。"
        />
      ) : filteredRecords.length === 0 ? (
        <div role="status" aria-live="polite">
          <EmptyState
            title="このテーマの記録はまだありません"
            message="別のテーマを選ぶと、ほかの記録を確認できます。"
          />
        </div>
      ) : (
        <ul aria-label="記録一覧" className="flex flex-col gap-4">
          {filteredRecords.map((record) => (
            <li
              key={record.id}
              className="rounded-lg border border-border bg-surface p-4"
            >
              <p className="text-sm text-muted">
                {formatRecordedAt(record.created_at)}
              </p>
              <p className="mt-1 text-lg font-bold">{record.theme.name}</p>
              <p className="text-sm">{record.selected_item.name}</p>
              <RecordContent record={record} />
              <div className="mt-4">
                <Link
                  href={recordDetailPath(record.id)}
                  aria-label={`${formatRecordedAt(record.created_at)}の記録の詳細を見る`}
                  className={`${linkClassName} w-full sm:w-auto`}
                >
                  詳細を見る
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 一覧での記録の内容。本人のことばと、家族の気づきを、混同しない表示にする(画面設計6.16)
function RecordContent({ record }: { record: ConversationRecordSummary }) {
  // ACP記録が0件で、振り返り原文のみが保存された記録
  if (record.has_reflection_only) {
    return <p className="mt-3 text-sm text-muted">振り返りのみの記録</p>;
  }
  // 大切なことばがなく、家族の気づきだけがある記録
  if (record.person_words.length === 0) {
    return (
      <p className="mt-3 text-sm text-muted">
        あなたの気づきが記録されています
      </p>
    );
  }

  const shown = record.person_words.slice(0, MAX_WORDS_IN_LIST);
  const rest = record.person_words.length - shown.length;
  return (
    <div className="mt-3">
      <p className="text-sm font-bold">大切なことば</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 font-semibold">
        {shown.map((word, index) => (
          <li key={index}>{word}</li>
        ))}
      </ul>
      {rest > 0 && <p className="mt-1 text-sm text-muted">ほか{rest}件</p>}
    </div>
  );
}
