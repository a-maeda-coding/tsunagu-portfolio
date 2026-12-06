"use client";

import { Button } from "@/components/ui/Button";
import type { DraftCandidate } from "@/types/api/conversation-sessions";

import {
  CATEGORY_LABELS,
  DRAFT_CATEGORIES,
  MAX_CANDIDATE_TEXT_LENGTH,
  validateCandidateText,
} from "../draft-candidates";

type CandidateCardProps = {
  candidate: DraftCandidate;
  index: number;
  onChange: (next: DraftCandidate) => void;
  // 指定した場合だけ「追加を取り消す」を表示する(追加後に未保存・空欄の候補)
  onCancel?: () => void;
};

// 整理候補1件の確認・修正(画面設計6.13)。文言・分類・記録に残すかを変更できる
export function CandidateCard({
  candidate,
  index,
  onChange,
  onCancel,
}: CandidateCardProps) {
  const textId = `candidate-${candidate.draft_id}-text`;
  // ラジオ選択は、候補ごとに別のグループにする(同じnameだと、候補どうしで選択が混ざる)
  const categoryName = `candidate-${candidate.draft_id}-category`;
  const errorId = `candidate-${candidate.draft_id}-error`;
  const textError = validateCandidateText(candidate.text);
  const unresolved =
    candidate.category === "uncertain" && candidate.include_in_record;
  const count = Array.from(candidate.text).length;

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-4 py-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={textId} className="font-semibold">
          候補{index + 1}
        </label>
        <textarea
          id={textId}
          value={candidate.text}
          onChange={(event) =>
            onChange({ ...candidate, text: event.target.value })
          }
          rows={3}
          aria-invalid={textError !== null}
          aria-describedby={textError ? errorId : undefined}
          className="w-full rounded-lg border border-accent-border bg-background px-3 py-2 text-foreground"
        />
        <p className="text-right text-sm text-muted">
          {count} / {MAX_CANDIDATE_TEXT_LENGTH}文字
        </p>
        {textError && (
          <p id={errorId} role="alert" className="text-sm text-error">
            {textError}
          </p>
        )}
      </div>

      {/* 分類は、ブラウザ標準のメニュー(select)ではなく、カード内に収まる縦並びの
          ラジオ選択にする(スマホ表示で選択肢がカード外へはみ出すため) */}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">分類</legend>
        {DRAFT_CATEGORIES.map((category) => (
          <label
            key={category}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-border bg-background px-3 py-2"
          >
            <input
              type="radio"
              name={categoryName}
              value={category}
              checked={candidate.category === category}
              onChange={() => onChange({ ...candidate, category })}
              className="size-5 accent-accent"
            />
            <span>{CATEGORY_LABELS[category]}</span>
          </label>
        ))}
      </fieldset>

      <label className="flex min-h-12 items-center gap-3 font-semibold">
        <input
          type="checkbox"
          checked={candidate.include_in_record}
          onChange={(event) =>
            onChange({
              ...candidate,
              include_in_record: event.target.checked,
            })
          }
          className="size-5 accent-accent"
        />
        記録に残す
      </label>

      {unresolved && (
        <p className="text-sm text-error">
          {`「${CATEGORY_LABELS.uncertain}」のままでは記録に残せません。分類を選び直すか、「記録に残す」を外してください。`}
        </p>
      )}

      {onCancel && (
        <Button
          type="button"
          variant="secondary"
          size="compact"
          onClick={onCancel}
          className="self-start"
        >
          追加を取り消す
        </Button>
      )}
    </li>
  );
}
