import type { Metadata } from "next";

import { AuthForm } from "@/features/auth/components/AuthForm";

export const metadata: Metadata = {
  title: "ログイン",
};

// UI-003 ログイン(画面設計6.3)
export default function LoginPage() {
  return <AuthForm mode="signIn" />;
}
