import type { Metadata } from "next";

import { PlanScreen } from "@/features/payments/components/PlanScreen";

export const metadata: Metadata = {
  title: "プラン",
};

// UI-021 プラン画面(画面設計6.21)
export default function PlanPage() {
  return <PlanScreen />;
}
