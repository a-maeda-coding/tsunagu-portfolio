"use client";

import { useState, type FormEvent, type ReactNode } from "react";

import { IllustrationSpace } from "@/components/brand/Illustration";
import { Button } from "@/components/ui/Button";
import type { PersonRelationship } from "@/types/api/persons";

import { validateDisplayName } from "../profile-validation";
import {
  isPersonRelationship,
  RELATIONSHIP_LABELS,
  RELATIONSHIP_OPTIONS,
} from "../relationship";

export type PersonProfileValues = {
  displayName: string;
  relationship: PersonRelationship;
};

type PersonProfileFormProps = {
  initialValues?: PersonProfileValues;
  submitLabel: string;
  submittingLabel: string;
  isSubmitting: boolean;
  // 保存の失敗など、フォームの外で起きたエラー(入力内容は保持したまま案内する)
  errorMessage: string | null;
  onSubmit: (values: PersonProfileValues) => void;
  // キャンセル・ログアウトなど、利用の文脈ごとの離脱操作
  secondaryAction?: ReactNode;
};

// 本人プロフィールの入力フォーム(画面設計6.4)。登録と編集で共用する
export function PersonProfileForm({
  initialValues,
  submitLabel,
  submittingLabel,
  isSubmitting,
  errorMessage,
  onSubmit,
  secondaryAction,
}: PersonProfileFormProps) {
  const [displayName, setDisplayName] = useState(
    initialValues?.displayName ?? "",
  );
  const [relationship, setRelationship] = useState<string>(
    initialValues?.relationship ?? "",
  );
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [relationshipError, setRelationshipError] = useState<string | null>(
    null,
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // 二重送信を防止する
    if (isSubmitting) {
      return;
    }

    const nextDisplayNameError = validateDisplayName(displayName);
    const nextRelationshipError = isPersonRelationship(relationship)
      ? null
      : "あなたから見た、この方との関係を選択してください。";
    setDisplayNameError(nextDisplayNameError);
    setRelationshipError(nextRelationshipError);
    if (nextDisplayNameError !== null || !isPersonRelationship(relationship)) {
      return;
    }

    onSubmit({ displayName: displayName.trim(), relationship });
  }

  return (
    <form
      className="flex flex-1 flex-col gap-5"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="flex flex-col gap-1">
        <label htmlFor="person-display-name" className="font-semibold">
          この方の呼び名
        </label>
        <input
          id="person-display-name"
          type="text"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          disabled={isSubmitting}
          aria-invalid={displayNameError !== null}
          aria-describedby={
            displayNameError !== null ? "person-display-name-error" : undefined
          }
          className="min-h-12 rounded-lg border border-accent-border bg-surface px-3 py-2"
        />
        {displayNameError !== null && (
          <p
            id="person-display-name-error"
            role="alert"
            className="text-sm text-error"
          >
            {displayNameError}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="person-relationship" className="font-semibold">
          あなたから見た、この方との関係
        </label>
        <select
          id="person-relationship"
          value={relationship}
          onChange={(event) => setRelationship(event.target.value)}
          disabled={isSubmitting}
          aria-invalid={relationshipError !== null}
          aria-describedby={
            relationshipError !== null ? "person-relationship-error" : undefined
          }
          className="min-h-12 rounded-lg border border-accent-border bg-surface px-3 py-2"
        >
          <option value="">選択してください</option>
          {RELATIONSHIP_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {RELATIONSHIP_LABELS[option]}
            </option>
          ))}
        </select>
        {relationshipError !== null && (
          <p
            id="person-relationship-error"
            role="alert"
            className="text-sm text-error"
          >
            {relationshipError}
          </p>
        )}
      </div>
      {errorMessage !== null && (
        <p role="alert" className="text-sm text-error">
          {errorMessage}
        </p>
      )}
      {/* ご家族との関係を登録・編集する画面なので、家のイラスト(飾り)を置く */}
      <IllustrationSpace name="house" />
      {/* 片手(右手の親指)で押しやすいよう、ボタンは画面の下のほうに寄せる */}
      <div className="mt-auto flex flex-col gap-3 pt-12 pb-10 sm:items-start">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? submittingLabel : submitLabel}
        </Button>
        {secondaryAction}
      </div>
    </form>
  );
}
