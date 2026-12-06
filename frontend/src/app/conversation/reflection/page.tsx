import type { Metadata } from "next";

import { ReflectionScreen } from "@/features/conversation-session/components/ReflectionScreen";

export const metadata: Metadata = {
  title: "振り返り入力",
};

export default function ReflectionPage() {
  return <ReflectionScreen />;
}
