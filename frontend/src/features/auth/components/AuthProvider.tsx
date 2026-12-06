"use client";

import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

import { syncMe } from "../api";
import { authenticateAndSync, type AuthMode } from "../auth-flow";

// loading：Firebaseの認証状態を確認中
export type AuthStatus = "loading" | "signedOut" | "signedIn";

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;
  signUp: (email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  // API呼び出し直前に取得する。期限切れのTokenはFirebase SDKが更新する
  getIdToken: () => Promise<string>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const firebaseConfigured = isFirebaseConfigured();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // Firebase未設定でも認証を使わない画面は表示できるよう、未ログインとして扱う。
  // 会員登録・ログインの実行時はFirebaseの初期化で失敗し、画面でエラーを案内する
  const [status, setStatus] = useState<AuthStatus>(
    firebaseConfigured ? "loading" : "signedOut",
  );
  // 登録・ログイン処理中は、DB同期が終わるまでログイン済みとして扱わない
  const isAuthenticatingRef = useRef(false);

  useEffect(() => {
    if (!firebaseConfigured) {
      return;
    }
    return onAuthStateChanged(getFirebaseAuth(), (nextUser) => {
      if (isAuthenticatingRef.current) {
        return;
      }
      setUser(nextUser);
      setStatus(nextUser ? "signedIn" : "signedOut");
    });
  }, []);

  const runAuthFlow = useCallback(
    async (mode: AuthMode, email: string, password: string) => {
      const auth = getFirebaseAuth();
      isAuthenticatingRef.current = true;
      try {
        const signedInUser = await authenticateAndSync({
          authenticate: () =>
            mode === "signUp"
              ? createUserWithEmailAndPassword(auth, email, password)
              : signInWithEmailAndPassword(auth, email, password),
          sync: syncMe,
          signOut: () => firebaseSignOut(auth),
        });
        setUser(signedInUser);
        setStatus("signedIn");
      } catch (error) {
        setUser(null);
        setStatus("signedOut");
        throw error;
      } finally {
        isAuthenticatingRef.current = false;
      }
    },
    [],
  );

  const signUp = useCallback(
    (email: string, password: string) => runAuthFlow("signUp", email, password),
    [runAuthFlow],
  );

  const signIn = useCallback(
    (email: string, password: string) => runAuthFlow("signIn", email, password),
    [runAuthFlow],
  );

  // ログイン中の一時状態(selected_person_id等)は、userがnullになったことを受けて
  // 各機能側でクリアする。永続ストレージのlast_selected_person_idは削除しない(画面設計6.19)
  const signOut = useCallback(async () => {
    await firebaseSignOut(getFirebaseAuth());
  }, []);

  const getIdToken = useCallback(async () => {
    if (!user) {
      throw new Error("User is not signed in.");
    }
    return user.getIdToken();
  }, [user]);

  const value = useMemo(
    () => ({ status, user, signUp, signIn, signOut, getIdToken }),
    [status, user, signUp, signIn, signOut, getIdToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
