import type { Metadata } from "next";

import { PersonSelect } from "@/features/persons/components/PersonSelect";

export const metadata: Metadata = {
  title: "本人の選択",
};

// UI-018 本人選択(画面設計6.18)
export default function PersonSelectPage() {
  return <PersonSelect />;
}
