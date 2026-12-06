import type { User, UserCredential } from "firebase/auth";

import type { SyncedUser } from "./api";

export type AuthMode = "signUp" | "signIn";

// 失敗した段階。Firebase認証とDB同期の失敗を区別して案内する(画面設計6.2・6.3)
export type AuthFailureStage = "firebase" | "sync";

export class AuthFlowError extends Error {
  stage: AuthFailureStage;
  firebaseCode: string | null;

  constructor(stage: AuthFailureStage, firebaseCode: string | null) {
    super(`auth flow failed at ${stage}`);
    this.name = "AuthFlowError";
    this.stage = stage;
    this.firebaseCode = firebaseCode;
  }
}

export type AuthFlowDeps = {
  authenticate: () => Promise<UserCredential>;
  sync: (token: string) => Promise<SyncedUser>;
  signOut: () => Promise<void>;
};

function getFirebaseErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

/**
 * Firebase認証 → ID Token取得 → POST /me/sync を順に行う。
 *
 * DB同期に失敗した場合はアプリ利用開始へ進めないよう、Firebaseからもサインアウトする。
 * 次回のログイン時に改めて同期する。
 */
export async function authenticateAndSync(deps: AuthFlowDeps): Promise<User> {
  let user: User;
  try {
    const credential = await deps.authenticate();
    user = credential.user;
  } catch (error) {
    throw new AuthFlowError("firebase", getFirebaseErrorCode(error));
  }

  try {
    const token = await user.getIdToken();
    await deps.sync(token);
  } catch {
    try {
      await deps.signOut();
    } catch {
      // サインアウトにも失敗した場合も、同期失敗として扱う
    }
    throw new AuthFlowError("sync", null);
  }

  return user;
}

const FIREBASE_ERROR_MESSAGES: Record<string, string> = {
  "auth/invalid-email": "メールアドレスの形式を確認してください。",
  "auth/missing-email": "メールアドレスを入力してください。",
  "auth/missing-password": "パスワードを入力してください。",
  "auth/email-already-in-use":
    "このメールアドレスは既に登録されています。ログイン画面からログインしてください。",
  "auth/weak-password": "パスワードは6文字以上で入力してください。",
  "auth/invalid-credential":
    "メールアドレスまたはパスワードが正しくありません。",
  "auth/user-not-found": "メールアドレスまたはパスワードが正しくありません。",
  "auth/wrong-password": "メールアドレスまたはパスワードが正しくありません。",
  "auth/too-many-requests":
    "試行回数が多すぎます。しばらく時間をおいてからお試しください。",
  "auth/network-request-failed":
    "通信に失敗しました。通信環境を確認してもう一度お試しください。",
};

const SYNC_ERROR_MESSAGES: Record<AuthMode, string> = {
  signUp:
    "アカウントは作成されましたが、利用開始の準備に失敗しました。時間をおいて、ログイン画面からログインしてください。",
  signIn:
    "ログイン後の準備に失敗しました。時間をおいてもう一度お試しください。",
};

const DEFAULT_FIREBASE_ERROR_MESSAGES: Record<AuthMode, string> = {
  signUp: "会員登録に失敗しました。時間をおいてもう一度お試しください。",
  signIn: "ログインに失敗しました。時間をおいてもう一度お試しください。",
};

export function getAuthErrorMessage(error: unknown, mode: AuthMode): string {
  if (error instanceof AuthFlowError) {
    if (error.stage === "sync") {
      return SYNC_ERROR_MESSAGES[mode];
    }
    if (error.firebaseCode && error.firebaseCode in FIREBASE_ERROR_MESSAGES) {
      return FIREBASE_ERROR_MESSAGES[error.firebaseCode];
    }
  }
  return DEFAULT_FIREBASE_ERROR_MESSAGES[mode];
}
