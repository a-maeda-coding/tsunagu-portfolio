import { apiFetch } from "@/lib/api-client";
import type {
  AcpThemeItemsResponse,
  AcpThemesResponse,
} from "@/types/api/acp-masters";
import type { PastWordsResponse } from "@/types/api/past-words";

// 会話開始前の選択(UI-006〜UI-009)で使うAPI。
// TokenはFirebase認証側から受け取り、ここでは取得しない(directory-structure 5.4)

// GET /acp-themes(API設計8.1)
export async function getAcpThemes(token: string): Promise<AcpThemesResponse> {
  const { data } = await apiFetch<AcpThemesResponse>("/acp-themes", {
    token,
  });
  return data;
}

// GET /acp-themes/{theme_id}/items(API設計8.2)
export async function getAcpThemeItems(
  themeId: number,
  token: string,
): Promise<AcpThemeItemsResponse> {
  const { data } = await apiFetch<AcpThemeItemsResponse>(
    `/acp-themes/${themeId}/items`,
    { token },
  );
  return data;
}

// GET /persons/{person_id}/past-words?theme_id={theme_id}(API設計9.1)
export async function getPastWords(
  personId: string,
  themeId: number,
  token: string,
): Promise<PastWordsResponse> {
  const query = new URLSearchParams({ theme_id: String(themeId) });
  const { data } = await apiFetch<PastWordsResponse>(
    `/persons/${encodeURIComponent(personId)}/past-words?${query}`,
    { token },
  );
  return data;
}
