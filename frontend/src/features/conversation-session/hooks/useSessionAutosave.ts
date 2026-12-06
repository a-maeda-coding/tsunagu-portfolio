"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api-client";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

// API応答から判定する、以後の保存を止める理由。画面ごとの理由はblock()で追加する
export type SessionBlockedReason =
  "notFound" | "stageChanged" | "planRestricted";

// 最後の入力から保存するまでの待ち時間(画面設計6.12・6.13)
const AUTOSAVE_DELAY_MS = 1000;

// 再読み込みを伴わず画面を開き直しても、旧画面が送信済みのPATCHと競合させない。
// 保存先(振り返り原文・整理候補)ごとに、sessionId単位で直列化する
const inFlightSaves = new Map<string, Promise<void>>();

type SessionAutosaveOptions<T> = {
  // 保存先の区別(例:"reflection"・"draft")。同じsessionの別の保存とは直列化しない
  kind: string;
  sessionId: string;
  initialValue: T;
  getIdToken: () => Promise<string>;
  save: (token: string, sessionId: string, value: T) => Promise<unknown>;
  isEqual: (a: T, b: T) => boolean;
  // 保存できない値ならErrorを返す。自動保存は行わず、明示保存(flush)ではこのErrorを投げる
  validate: (value: T) => Error | null;
  // validateで保存できない場合に、保存状態をerrorにするか(振り返り原文の文字数超過で使う)
  invalidMarksError?: boolean;
};

/**
 * 途中会話の自動保存の共通処理(directory-structure 5.3)。
 *
 * - 最後の入力から1000ms後に保存する。保存できない値(validate)は自動保存しない
 * - 同じsession・同じ保存先のPATCHを直列化し、古い保存結果で編集中の値を上書きしない
 * - 404／409 INVALID_STAGE／利用制限では以後の保存を止め、理由をblockedReasonで返す
 * - 未保存の変更がある間はページ離脱を警告する
 * - flush()は、保存中の再編集も含めて最新内容の保存完了を待つ(明示的な遷移用)
 */
export function useSessionAutosave<T, R extends string = never>({
  kind,
  sessionId,
  initialValue,
  getIdToken,
  save,
  isEqual,
  validate,
  invalidMarksError = false,
}: SessionAutosaveOptions<T>) {
  const flightKey = `${kind}:${sessionId}`;
  const [value, setValue] = useState(initialValue);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [blockedReason, setBlockedReason] = useState<
    SessionBlockedReason | R | null
  >(null);
  const latestValue = useRef(initialValue);
  const savedValue = useRef(initialValue);
  const inputVersion = useRef(0);
  const lastAttemptedVersion = useRef<number | null>(null);
  const pendingSave = useRef<Promise<void> | null>(null);
  const saveFailed = useRef(false);
  const blockedError = useRef<Error | null>(null);
  const discarded = useRef(false);
  const paused = useRef(false);
  const active = useRef(true);
  // 呼び出し側が毎回新しい関数を渡しても、保存処理を作り直さない
  const callbacks = useRef({ save, isEqual, validate });
  useEffect(() => {
    callbacks.current = { save, isEqual, validate };
  });

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const isSaved = useCallback(
    () => callbacks.current.isEqual(latestValue.current, savedValue.current),
    [],
  );

  const isDirty = useCallback(
    () => !isSaved() || pendingSave.current !== null || saveFailed.current,
    [isSaved],
  );

  const update = useCallback(
    (next: T | ((current: T) => T)) => {
      inputVersion.current += 1;
      const resolved =
        typeof next === "function"
          ? (next as (current: T) => T)(latestValue.current)
          : next;
      latestValue.current = resolved;
      setValue(resolved);
      setHasUnsavedChanges(isDirty());
      setSaveStatus(pendingSave.current !== null ? "saving" : "idle");
    },
    [isDirty],
  );

  // 実行中・送信済みのPATCHの完了を待つ(失敗はその保存処理が表示する)
  const waitForPendingSaves = useCallback(async () => {
    while (true) {
      const pending = pendingSave.current ?? inFlightSaves.get(flightKey);
      if (pending === undefined || pending === null) {
        return;
      }
      try {
        await pending;
      } catch {
        // 先の保存の失敗はその保存処理が表示する。後続の値は呼び出し側で別途判定する
      }
    }
  }, [flightKey]);

  const saveOnce = useCallback(
    async (canSave: () => boolean = () => true) => {
      // 待ち終わってから保存を始めるまでの間に、同時に待っていた別の保存が
      // 先に始まることがある。始める直前に同期的に確認し直し、保存を直列に保つ
      do {
        await waitForPendingSaves();
      } while (
        pendingSave.current !== null ||
        inFlightSaves.get(flightKey) !== undefined
      );
      // 待機中に入力が変わった自動保存は、新しいdebounceに任せる
      if (
        !active.current ||
        discarded.current ||
        paused.current ||
        !canSave()
      ) {
        return;
      }
      if (blockedError.current !== null) {
        throw blockedError.current;
      }
      const current = latestValue.current;
      const invalid = callbacks.current.validate(current);
      if (invalid !== null) {
        if (invalidMarksError) {
          setSaveStatus("error");
        }
        throw invalid;
      }
      if (isSaved() && !saveFailed.current) {
        return;
      }

      lastAttemptedVersion.current = inputVersion.current;
      setHasUnsavedChanges(true);
      setSaveStatus("saving");
      const operation = (async () => {
        const token = await getIdToken();
        if (!active.current || discarded.current) {
          return;
        }
        await callbacks.current.save(token, sessionId, current);
        savedValue.current = current;
        saveFailed.current = false;
      })();
      pendingSave.current = operation;
      inFlightSaves.set(flightKey, operation);
      const clearInFlight = () => {
        if (inFlightSaves.get(flightKey) === operation) {
          inFlightSaves.delete(flightKey);
        }
      };
      void operation.then(clearInFlight, clearInFlight);

      try {
        await operation;
        if (active.current) {
          setSaveStatus(isSaved() ? "saved" : "idle");
        }
      } catch (error) {
        if (active.current) {
          saveFailed.current = true;
          if (
            error instanceof ApiError &&
            (error.status === 404 ||
              (error.status === 409 && error.code === "INVALID_STAGE") ||
              error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
              error.code === "FAMILY_PLAN_REQUIRED")
          ) {
            blockedError.current = error;
            setBlockedReason(
              error.code === "FREE_PERSON_SELECTION_REQUIRED" ||
                error.code === "FAMILY_PLAN_REQUIRED"
                ? "planRestricted"
                : error.status === 404
                  ? "notFound"
                  : "stageChanged",
            );
          }
          setSaveStatus("error");
        }
        throw error;
      } finally {
        if (pendingSave.current === operation) {
          pendingSave.current = null;
        }
        if (active.current) {
          setHasUnsavedChanges(
            !discarded.current && (!isSaved() || saveFailed.current),
          );
        }
      }
    },
    [
      getIdToken,
      sessionId,
      flightKey,
      invalidMarksError,
      isSaved,
      waitForPendingSaves,
    ],
  );

  // 明示操作だけは、保存中の再編集も含めて最新内容の保存完了を待つ
  const flush = useCallback(async () => {
    do {
      await saveOnce();
    } while (active.current && !discarded.current && !isSaved());
    return active.current && !discarded.current;
  }, [saveOnce, isSaved]);

  useEffect(() => {
    if (
      (callbacks.current.isEqual(value, savedValue.current) &&
        pendingSave.current === null &&
        !saveFailed.current) ||
      callbacks.current.validate(value) !== null ||
      blockedReason !== null
    ) {
      return;
    }

    const version = inputVersion.current;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void saveOnce(
        () =>
          !cancelled &&
          version === inputVersion.current &&
          // 明示保存で送信済みの入力は、失敗していても自動再試行しない
          version !== lastAttemptedVersion.current,
      ).catch(() => {
        // 画面のエラー状態で再保存を案内し、入力は保持する
      });
    }, AUTOSAVE_DELAY_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value, saveOnce, blockedReason]);

  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      if (discarded.current || !isDirty()) {
        return;
      }
      event.preventDefault();
      // 旧ブラウザ用。表示される確認文はブラウザが決める
      event.returnValue = "unsaved";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsavedChanges, isDirty]);

  // 画面内の破棄確認を承認した場合だけ、警告と未送信の保存を止める
  const discard = useCallback(() => {
    discarded.current = true;
    setHasUnsavedChanges(false);
  }, []);

  // 画面固有の理由で以後の保存を止める(例:別タブとの原文競合)
  const block = useCallback(
    (reason: SessionBlockedReason | R, error: Error) => {
      blockedError.current = error;
      setBlockedReason(reason);
    },
    [],
  );

  // 一時的に新しい保存を開始しない(例:AI整理中)。resume()で再開し、未保存表示を更新する
  const pause = useCallback(() => {
    paused.current = true;
  }, []);
  const resume = useCallback(() => {
    paused.current = false;
    if (!active.current || discarded.current) {
      return;
    }
    setHasUnsavedChanges(!isSaved() || saveFailed.current);
  }, [isSaved]);
  const isPaused = useCallback(() => paused.current, []);

  // この保存先へは以後保存しない状態で終える(例:AI整理の成功後)
  const complete = useCallback(() => {
    paused.current = true;
    discarded.current = true;
    saveFailed.current = false;
    setHasUnsavedChanges(false);
    setSaveStatus("saved");
  }, []);

  const getLatestValue = useCallback(() => latestValue.current, []);
  const isActive = useCallback(() => active.current && !discarded.current, []);

  return {
    value,
    update,
    flush,
    saveStatus,
    hasUnsavedChanges,
    blockedReason,
    discard,
    block,
    pause,
    resume,
    isPaused,
    complete,
    getLatestValue,
    waitForPendingSaves,
    isActive,
  };
}
