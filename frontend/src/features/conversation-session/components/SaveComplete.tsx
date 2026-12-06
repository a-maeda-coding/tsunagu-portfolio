"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { PageLayout } from "@/components/layout/PageLayout";
import { getButtonClassName } from "@/components/ui/Button";
import { LoadingState } from "@/components/ui/LoadingState";
import {
  RECORDS_PATH,
  recordDetailPath,
} from "@/features/conversation-records/paths";
import { HOME_PATH } from "@/features/persons/paths";

import { useConversationCompletion } from "./ConversationCompletionProvider";

const primaryLinkClassName = getButtonClassName("primary");

const secondaryLinkClassName = getButtonClassName("secondary");

// UI-015 保存完了(画面設計6.15)。
// UI-014で正式保存(complete)が成功した直後だけ表示する。本画面ではAPIを呼ばず、
// 正式保存を再実行しない。成功結果を持たずに開かれた場合(直接アクセス・再読み込み・
// 戻る操作など)は、保存完了を表示せず、記録一覧へ案内する
export function SaveComplete() {
  const { replace } = useRouter();
  const { completedRecordId, clearCompleted } = useConversationCompletion();
  // 表示開始時の結果だけを使い、Context側は消費する。
  // ブラウザの戻る・進むで、古い成功結果が再利用されないようにする
  const [recordId] = useState(completedRecordId);

  useEffect(() => {
    clearCompleted();
  }, [clearCompleted]);

  useEffect(() => {
    if (recordId === null) {
      replace(RECORDS_PATH);
    }
  }, [recordId, replace]);

  if (recordId === null) {
    return (
      <PageLayout>
        <LoadingState />
      </PageLayout>
    );
  }

  return (
    <PageLayout className="gap-6">
      <h1 className="text-2xl font-semibold">保存が完了しました</h1>

      <p>今回の会話を、記録として残しました。</p>

      {/* 「記録を書き残した」を表す、ペンのイラスト(飾り) */}
      <IllustrationSpace name="pen" />

      {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
      <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
        <Link
          href={recordDetailPath(recordId)}
          className={primaryLinkClassName}
        >
          保存した記録を確認する
        </Link>
        <Link href={HOME_PATH} className={secondaryLinkClassName}>
          ホームへ戻る
        </Link>
      </div>
    </PageLayout>
  );
}
