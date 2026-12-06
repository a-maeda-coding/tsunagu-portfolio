"use client";

import { useState } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import type { PastWord } from "@/types/api/past-words";

import type { LoadStatus } from "../types";
import { OptionButton } from "./OptionButton";

// API設計9.1・画面設計6.9：表示する候補は最大3件
const MAX_PAST_WORDS = 3;

const recordedDateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
});

function formatRecordedDate(recordedAt: string): string | null {
  const date = new Date(recordedAt);
  return Number.isNaN(date.getTime()) ? null : recordedDateFormat.format(date);
}

type PastWordsSelectionProps = {
  status: LoadStatus;
  pastWords: readonly PastWord[];
  // 戻ってきた場合に、前回選択していた候補を初期状態として表示する
  initialSelectedId: string | null;
  // 1件選択して進む場合はその候補、選択せずに進む場合はnull
  onProceed: (pastWord: PastWord | null) => void;
  onRetry: () => void;
};

// UI-009 過去の「大切なことば」選択(画面設計6.9)。
// 過去の発言は、本人の現在の意思ではなく、今の気持ちを改めて確認するための
// 会話材料として扱う。候補0件の場合は本画面を表示せず、呼び出し側でスキップする
export function PastWordsSelection({
  status,
  pastWords,
  initialSelectedId,
  onProceed,
  onRetry,
}: PastWordsSelectionProps) {
  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">以前の「大切なことば」</h1>
        <p className="[word-break:auto-phrase]">
          以前、ご本人が話していたことばです。今の気持ちを改めて聞いてみるきっかけとして、1つ選ぶことができます。選ばずに進むこともできます。
        </p>
      </div>
      {status === "loading" && <LoadingState />}
      {status === "error" && (
        <div className="flex flex-col gap-3">
          <ErrorState
            title="以前の「大切なことば」を読み込めませんでした"
            message="現在、以前の記録を利用できません。通信状況を確認して、もう一度お試しください。"
          />
          <Button onClick={onRetry} className="self-start">
            もう一度読み込む
          </Button>
        </div>
      )}
      {status === "ready" && (
        <PastWordChoices
          pastWords={pastWords.slice(0, MAX_PAST_WORDS)}
          initialSelectedId={initialSelectedId}
          onProceed={onProceed}
        />
      )}
    </div>
  );
}

function PastWordChoices({
  pastWords,
  initialSelectedId,
  onProceed,
}: Pick<
  PastWordsSelectionProps,
  "pastWords" | "initialSelectedId" | "onProceed"
>) {
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    pastWords.some((pastWord) => pastWord.id === initialSelectedId)
      ? initialSelectedId
      : null,
  );
  const selected =
    pastWords.find((pastWord) => pastWord.id === selectedId) ?? null;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <ul className="flex flex-col gap-2">
        {pastWords.map((pastWord, wordIndex) => {
          const recordedDate = formatRecordedDate(pastWord.recorded_at);
          return (
            <li key={pastWord.id}>
              <OptionButton
                index={wordIndex}
                selected={pastWord.id === selectedId}
                // 複数選択は不可。選択中の候補をもう一度押すと選択を解除する
                onClick={() =>
                  setSelectedId((current) =>
                    current === pastWord.id ? null : pastWord.id,
                  )
                }
              >
                {/* ユーザー入力由来の本文は、Reactの標準エスケープで文字列として表示する */}
                <span className="block whitespace-pre-wrap">
                  {pastWord.text}
                </span>
                {recordedDate && (
                  <span className="mt-1 block text-sm font-normal text-muted">
                    {recordedDate}の記録
                  </span>
                )}
              </OptionButton>
            </li>
          );
        })}
      </ul>
      {/* 以前のことばが育っていくイメージの、木のイラスト(飾り) */}
      <IllustrationSpace name="tree" />
      {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
      <div className="mt-auto flex flex-col gap-3 pt-6 pb-10 sm:flex-row">
        <Button
          disabled={selected === null}
          onClick={() => onProceed(selected)}
        >
          選んだことばで進む
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => onProceed(null)}
        >
          選択せずに進む
        </Button>
      </div>
    </div>
  );
}
