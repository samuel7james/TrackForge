"use client";

import Link from "next/link";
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
    <div className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-border/50 bg-card/80 p-6 shadow-lg">
        <h1 className="text-lg font-semibold tracking-tight">
          {isRegister ? "Create your account" : "Sign in"}
        </h1>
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
      </div>
    </div>
  );
}
