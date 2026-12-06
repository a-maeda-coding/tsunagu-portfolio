import { apiFetch } from "@/lib/api-client";
import type {
  PersonCreateRequest,
  PersonDetail,
  PersonListResponse,
  PersonSummary,
  PersonUpdateRequest,
} from "@/types/api/persons";

// API設計7.3 GET /persons：ログインユーザーに紐づく本人の一覧を取得する。
// 失敗時はapiFetchが投げるApiErrorをそのまま呼び出し元へ伝える
export async function fetchPersons(token: string): Promise<PersonSummary[]> {
  const { data } = await apiFetch<PersonListResponse>("/persons", { token });

  return data.persons;
}

// API設計7.4 GET /persons/{person_id}：本人の詳細を取得する
export async function fetchPerson(
  token: string,
  personId: string,
): Promise<PersonDetail> {
  const { data } = await apiFetch<PersonDetail>(
    `/persons/${encodeURIComponent(personId)}`,
    { token },
  );

  return data;
}

// API設計7.2 POST /persons：本人を登録する。
// 上限(409 PERSON_LIMIT_REACHED)や入力不正(422)は、ApiErrorとして呼び出し元へ伝える
export async function createPerson(
  token: string,
  input: PersonCreateRequest,
): Promise<PersonDetail> {
  const { data } = await apiFetch<PersonDetail>("/persons", {
    method: "POST",
    token,
    body: JSON.stringify(input),
  });

  return data;
}

// API設計7.5 PATCH /persons/{person_id}：本人プロフィール(呼び名・本人との関係)を修正する。
// 入力不正(422)などは、ApiErrorとして呼び出し元へ伝える
export async function updatePerson(
  token: string,
  personId: string,
  input: PersonUpdateRequest,
): Promise<PersonDetail> {
  const { data } = await apiFetch<PersonDetail>(
    `/persons/${encodeURIComponent(personId)}`,
    {
      method: "PATCH",
      token,
      body: JSON.stringify(input),
    },
  );

  return data;
}
