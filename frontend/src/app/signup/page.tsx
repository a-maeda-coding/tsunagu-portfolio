import type { Metadata } from "next";

import { AuthForm } from "@/features/auth/components/AuthForm";

export const metadata: Metadata = {
  title: "会員登録",
};

// UI-002 会員登録(画面設計6.2)
export default function SignupPage() {
  return <AuthForm mode="signUp" />;
}
