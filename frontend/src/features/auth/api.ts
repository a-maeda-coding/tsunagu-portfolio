import { apiFetch } from "@/lib/api-client";

// API設計7章 POST /me/sync のResponse
export type SyncedUser = {
  id: string;
  firebase_uid: string;
  created_at: string;
};

export async function syncMe(token: string): Promise<SyncedUser> {
  const { data } = await apiFetch<SyncedUser>("/me/sync", {
    method: "POST",
    token,
  });

  return data;
}
