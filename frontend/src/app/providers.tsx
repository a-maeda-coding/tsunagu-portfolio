"use client";

import type { ReactNode } from "react";

import { AuthProvider } from "@/features/auth/components/AuthProvider";
import { SelectedPersonProvider } from "@/features/persons/components/SelectedPersonProvider";
import { PlanNavigationProvider } from "@/features/payments/components/PlanNavigationProvider";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <SelectedPersonProvider>
        <PlanNavigationProvider>{children}</PlanNavigationProvider>
      </SelectedPersonProvider>
    </AuthProvider>
  );
}
