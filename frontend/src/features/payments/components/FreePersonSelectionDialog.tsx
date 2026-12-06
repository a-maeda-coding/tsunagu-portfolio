"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { usePersonSelection } from "@/features/persons/components/SelectedPersonProvider";
import { HOME_PATH } from "@/features/persons/paths";
import { RELATIONSHIP_LABELS } from "@/features/persons/relationship";
import { ApiError } from "@/lib/api-client";
import type { PlanState } from "@/types/api/payments";
import type { PersonSummary } from "@/types/api/persons";

import { fetchPlan, selectFreePerson } from "../api";

type FreePersonSelectionDialogProps = {
  open: boolean;
  persons: PersonSummary[];
  planState: PlanState;
  onClose: () => void;
  onPlanStateChange?: (planState: PlanState) => void;
};

type DialogMessage = "none" | "unknown" | "updated";
type VerificationReason = "conflict" | "result-unknown" | "manual";
type LatestStateResult =
  "confirmed" | "settled-elsewhere" | "selection-required";

export function FreePersonSelectionDialog({
  open,
  persons,
  planState,
  onClose,
  onPlanStateChange,
}: FreePersonSelectionDialogProps) {
  const { replace } = useRouter();
  const { getIdToken } = useAuth();
  const { selectPerson } = usePersonSelection();
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [selectionEpoch, setSelectionEpoch] = useState(
    planState.selection_epoch,
  );
  const [message, setMessage] = useState<DialogMessage>("none");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectionLocked, setSelectionLocked] = useState(false);
  const [dialogWasOpen, setDialogWasOpen] = useState(open);

  if (dialogWasOpen !== open) {
    setDialogWasOpen(open);
    setSelectedPersonId(null);
    setMessage("none");
    setSelectionLocked(false);
    setSelectionEpoch(planState.selection_epoch);
  }

  if (!open) {
    return null;
  }

  function finishWithConfirmedPerson(confirmedPersonId: string) {
    selectPerson(confirmedPersonId);
    onClose();
    replace(HOME_PATH);
  }

  function applyLatestState(
    latest: PlanState,
    expectedPersonId: string | null,
    reason: VerificationReason,
  ): LatestStateResult {
    onPlanStateChange?.(latest);

    const confirmedPersonId = latest.free_person_id;
    if (
      confirmedPersonId !== null &&
      confirmedPersonId === expectedPersonId &&
      persons.some((person) => person.id === confirmedPersonId)
    ) {
      finishWithConfirmedPerson(confirmedPersonId);
      return "confirmed";
    }

    if (confirmedPersonId !== null) {
      setSelectedPersonId(confirmedPersonId);
      setSelectionLocked(true);
      setMessage("updated");
      return "settled-elsewhere";
    }

    if (!latest.free_person_selection_required) {
      setSelectionLocked(true);
      setMessage("updated");
      return "settled-elsewhere";
    }

    const epochChanged = latest.selection_epoch !== selectionEpoch;
    setSelectionEpoch(latest.selection_epoch);
    setSelectionLocked(false);
    if (epochChanged) {
      setSelectedPersonId(null);
      setMessage("updated");
    } else {
      setMessage(reason === "conflict" ? "updated" : "none");
    }
    return "selection-required";
  }

  async function verifyLatestState(
    expectedPersonId: string | null,
    reason: VerificationReason,
  ) {
    try {
      const token = await getIdToken();
      const latest = await fetchPlan(token);
      applyLatestState(latest, expectedPersonId, reason);
    } catch {
      setMessage("unknown");
    }
  }

  async function handleConfirm() {
    if (selectedPersonId === null || isSubmitting || message === "unknown") {
      return;
    }

    setIsSubmitting(true);
    setMessage("none");
    try {
      const token = await getIdToken();
      const nextPlanState = await selectFreePerson(token, {
        person_id: selectedPersonId,
        selection_epoch: selectionEpoch,
      });
      const result = applyLatestState(
        nextPlanState,
        selectedPersonId,
        "result-unknown",
      );
      if (result === "selection-required") {
        setMessage("unknown");
      }
    } catch (error) {
      await verifyLatestState(
        selectedPersonId,
        error instanceof ApiError && error.status === 409
          ? "conflict"
          : "result-unknown",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRecheck() {
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    await verifyLatestState(selectedPersonId, "manual");
    setIsSubmitting(false);
  }

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-person-dialog-title"
        aria-describedby="free-person-dialog-description"
        className="max-h-full w-full max-w-lg overflow-y-auto rounded-xl bg-surface p-6 shadow-lg"
      >
        <h2
          id="free-person-dialog-title"
          className="text-xl font-semibold text-foreground"
        >
          無料で会話を記録する方を1名選んでください
        </h2>

        <p
          id="free-person-dialog-description"
          className="mt-3 text-sm leading-6 text-muted [word-break:auto-phrase]"
        >
          無料利用では、会話を記録できる方は1名です。つなぐプラス（有料プラン）では、最大3名まで登録して会話を記録できます。ここで選んだ方は、次につなぐプラスを利用するまで変更できません。
          {persons.length > 1 && (
            <> 選ばなかった方の保存済み記録も、引き続き閲覧できます。</>
          )}
        </p>

        <fieldset
          className="mt-5 flex flex-col gap-3"
          disabled={isSubmitting || selectionLocked}
        >
          <legend className="sr-only">無料で会話を記録する方</legend>
          {persons.map((person) => (
            <label
              key={person.id}
              className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-3 hover:border-accent-border"
            >
              <input
                type="radio"
                name="free-person"
                value={person.id}
                checked={selectedPersonId === person.id}
                onChange={() => {
                  setSelectedPersonId(person.id);
                  if (message === "updated") {
                    setMessage("none");
                  }
                }}
                className="h-5 w-5 accent-accent"
              />
              <span className="font-medium">{person.display_name}</span>
              <span className="text-sm text-muted">
                {RELATIONSHIP_LABELS[person.relationship]}
              </span>
            </label>
          ))}
        </fieldset>

        {message !== "none" && (
          <div
            role="alert"
            className="mt-5 rounded-lg border border-error bg-error-background px-4 py-3"
          >
            <p className="text-sm text-foreground">
              {message === "unknown"
                ? "選択結果を確認できませんでした。もう一度確認してください。"
                : "利用状況が更新されました。最新の状態をご確認ください。"}
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={isSubmitting}
          >
            今は選ばない
          </Button>

          {message === "unknown" ? (
            <Button
              onClick={() => void handleRecheck()}
              disabled={isSubmitting}
            >
              {isSubmitting ? "確認しています…" : "再確認する"}
            </Button>
          ) : (
            <Button
              onClick={() => void handleConfirm()}
              disabled={
                selectedPersonId === null || isSubmitting || selectionLocked
              }
            >
              {isSubmitting ? "確認しています…" : "この方に決定する"}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
