"use client";

import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/features/auth/components/AuthProvider";

import type { LoadStatus } from "../types";

export type ResourceState<T> = {
  status: LoadStatus;
  data: T | null;
  retry: () => void;
};

type Result<T> = {
  load: (token: string) => Promise<T>;
  attempt: number;
  status: "ready" | "error";
  data: T | null;
};

// Firebase ID Tokenを呼び出し直前に取得してAPIを呼び、読み込み状態を返す。
// loadが変わった(テーマ変更等)場合や再読み込み時は、以前の応答を使わない。
// loadは呼び出し側でuseCallbackにより安定させる。nullの場合は読み込まない
export function useAuthorizedResource<T>(
  load: ((token: string) => Promise<T>) | null,
): ResourceState<T> {
  const { status: authStatus, getIdToken } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);

  useEffect(() => {
    if (load === null || authStatus !== "signedIn") {
      return;
    }
    let cancelled = false;
    getIdToken()
      .then(load)
      .then(
        (data) => {
          if (!cancelled) {
            setResult({ load, attempt, status: "ready", data });
          }
        },
        () => {
          if (!cancelled) {
            setResult({ load, attempt, status: "error", data: null });
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [load, attempt, authStatus, getIdToken]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (authStatus === "signedOut") {
    // 未ログインではAPIを呼べない。ログイン画面への誘導は呼び出し側で行う
    return { status: "error", data: null, retry };
  }
  // 今回の読み込みに対応する結果がまだない場合は読み込み中とする
  if (
    load === null ||
    result === null ||
    result.load !== load ||
    result.attempt !== attempt
  ) {
    return { status: "loading", data: null, retry };
  }
  return { status: result.status, data: result.data, retry };
}
