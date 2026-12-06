"use client";

import { useCallback } from "react";

import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";
import type { PastWord } from "@/types/api/past-words";

import { getAcpThemeItems, getAcpThemes, getPastWords } from "../api";
import type { LoadStatus } from "../types";
import { useAuthorizedResource } from "./useAuthorizedResource";

type ListState<T> = {
  status: LoadStatus;
  data: readonly T[];
  retry: () => void;
};

// UI-006 テーマ選択：GET /acp-themes
export function useAcpThemes(): ListState<AcpTheme> {
  const load = useCallback(
    (token: string) => getAcpThemes(token).then((res) => res.themes),
    [],
  );
  const { status, data, retry } = useAuthorizedResource(load);
  return { status, data: data ?? [], retry };
}

// UI-007・UI-008：GET /acp-themes/{theme_id}/items。テーマ未選択なら読み込まない
export function useAcpThemeItems(themeId: number | null): ListState<AcpItem> {
  const load = useCallback(
    (token: string) =>
      themeId === null
        ? Promise.resolve([])
        : getAcpThemeItems(themeId, token).then((res) => res.items),
    [themeId],
  );
  const { status, data, retry } = useAuthorizedResource(
    themeId === null ? null : load,
  );
  return { status, data: data ?? [], retry };
}

// UI-009：GET /persons/{person_id}/past-words?theme_id=。テーマ未選択なら読み込まない
export function usePastWords(
  personId: string,
  themeId: number | null,
): ListState<PastWord> {
  const load = useCallback(
    (token: string) =>
      themeId === null
        ? Promise.resolve([])
        : getPastWords(personId, themeId, token).then((res) => res.past_words),
    [personId, themeId],
  );
  const { status, data, retry } = useAuthorizedResource(
    themeId === null ? null : load,
  );
  return { status, data: data ?? [], retry };
}
