"use client";

import Link from "next/link";
import { AuthCard } from "./auth-card";
import { AuthForm, type AuthMode } from "./auth-form";

export function AuthPage({
  mode,
  next,
  defaultUsername,
}: {
  mode: AuthMode;
  /** Already checked by safeNextPath on the server. */
  next: string | null;
  defaultUsername?: string;
}) {
  const isRegister = mode === "register";
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <AuthCard title={isRegister ? "Create your account" : "Sign in"}>
        <AuthForm
          mode={mode}
          defaultUsername={defaultUsername}
          // A full page load, so nothing rendered while signed out survives.
          onSuccess={() => window.location.assign(next ?? "/account")}
        />
        <p className="text-center text-sm text-muted-foreground">
          {isRegister ? "Already have an account? " : "New here? "}
          <Link
            href={(isRegister ? "/login" : "/register") + query}
            className="text-foreground underline underline-offset-4"
          >
            {isRegister ? "Sign in" : "Create an account"}
          </Link>
        </p>
    </AuthCard>
  );
}
