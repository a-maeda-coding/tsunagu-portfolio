import type { User, UserCredential } from "firebase/auth";
import { describe, expect, it, vi } from "vitest";

import {
  AuthFlowError,
  authenticateAndSync,
  getAuthErrorMessage,
} from "./auth-flow";

const SYNCED_USER = {
  id: "test-user-id",
  firebase_uid: "test-firebase-uid",
  created_at: "2026-10-01T10:00:00+09:00",
};

function createCredential(
  getIdToken = vi.fn().mockResolvedValue("test-token"),
) {
  const user = { getIdToken } as unknown as User;
  return { user } as UserCredential;
}

function firebaseError(code: string) {
  return Object.assign(new Error("firebase error"), { code });
}

describe("authenticateAndSync", () => {
  it("syncs with the ID token after authentication", async () => {
    const credential = createCredential();
    const sync = vi.fn().mockResolvedValue(SYNCED_USER);
    const signOut = vi.fn().mockResolvedValue(undefined);

    const user = await authenticateAndSync({
      authenticate: vi.fn().mockResolvedValue(credential),
      sync,
      signOut,
    });

    expect(user).toBe(credential.user);
    expect(sync).toHaveBeenCalledWith("test-token");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("does not sync when Firebase authentication fails", async () => {
    const sync = vi.fn();
    const signOut = vi.fn();

    const result = authenticateAndSync({
      authenticate: vi
        .fn()
        .mockRejectedValue(firebaseError("auth/invalid-credential")),
      sync,
      signOut,
    });

    await expect(result).rejects.toMatchObject({
      stage: "firebase",
      firebaseCode: "auth/invalid-credential",
    });
    expect(sync).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("signs out when DB sync fails", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);

    const result = authenticateAndSync({
      authenticate: vi.fn().mockResolvedValue(createCredential()),
      sync: vi.fn().mockRejectedValue(new Error("sync failed")),
      signOut,
    });

    await expect(result).rejects.toMatchObject({ stage: "sync" });
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("treats ID token failure as sync failure and signs out", async () => {
    const sync = vi.fn();
    const signOut = vi.fn().mockResolvedValue(undefined);

    const result = authenticateAndSync({
      authenticate: vi
        .fn()
        .mockResolvedValue(
          createCredential(vi.fn().mockRejectedValue(new Error("no token"))),
        ),
      sync,
      signOut,
    });

    await expect(result).rejects.toMatchObject({ stage: "sync" });
    expect(sync).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("still reports sync failure when sign out also fails", async () => {
    const result = authenticateAndSync({
      authenticate: vi.fn().mockResolvedValue(createCredential()),
      sync: vi.fn().mockRejectedValue(new Error("sync failed")),
      signOut: vi.fn().mockRejectedValue(new Error("sign out failed")),
    });

    await expect(result).rejects.toMatchObject({ stage: "sync" });
  });
});

describe("getAuthErrorMessage", () => {
  it("distinguishes sync failure after sign up from Firebase registration", () => {
    const message = getAuthErrorMessage(
      new AuthFlowError("sync", null),
      "signUp",
    );

    expect(message).toContain("アカウントは作成されました");
  });

  it("returns sync failure message for sign in", () => {
    expect(getAuthErrorMessage(new AuthFlowError("sync", null), "signIn")).toBe(
      "ログイン後の準備に失敗しました。時間をおいてもう一度お試しください。",
    );
  });

  it("maps known Firebase error codes", () => {
    expect(
      getAuthErrorMessage(
        new AuthFlowError("firebase", "auth/email-already-in-use"),
        "signUp",
      ),
    ).toContain("既に登録されています");
    expect(
      getAuthErrorMessage(
        new AuthFlowError("firebase", "auth/invalid-credential"),
        "signIn",
      ),
    ).toBe("メールアドレスまたはパスワードが正しくありません。");
  });

  it("falls back to a generic message for unknown errors", () => {
    expect(
      getAuthErrorMessage(
        new AuthFlowError("firebase", "auth/unknown-code"),
        "signIn",
      ),
    ).toBe("ログインに失敗しました。時間をおいてもう一度お試しください。");
    expect(getAuthErrorMessage(new Error("unexpected"), "signUp")).toBe(
      "会員登録に失敗しました。時間をおいてもう一度お試しください。",
    );
  });
});
