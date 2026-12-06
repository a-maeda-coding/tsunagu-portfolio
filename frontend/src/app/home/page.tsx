import type { Metadata } from "next";

import { PersonHome } from "@/features/persons/components/PersonHome";

export const metadata: Metadata = {
  title: "ホーム",
};

// UI-005 本人ホーム(画面設計6.5)
export default function HomePage() {
  return <PersonHome />;
}
