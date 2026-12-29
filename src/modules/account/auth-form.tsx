"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_EMAIL_LENGTH } from "@/lib/auth/email";
import { MAX_PASSWORD_LENGTH, MAX_USERNAME_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/username";

const EMAIL_ENABLED = process.env.EMAIL_ENABLED === "1";

export type AuthMode = "login" | "register";

/** Just the form: the /login and /register pages and the editor's sign-in
 * dialog each supply their own frame, heading and what happens next. */
export function AuthForm({
  mode,
  defaultUsername = "",
  onSuccess,
}: {
  mode: AuthMode;
  defaultUsername?: string;
  onSuccess: (username: string) => void;
}) {
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isRegister = mode === "register";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, email: isRegister ? email : undefined }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? "Something went wrong");
        return;
      }
      if (body.emailPending) toast.success("Check your inbox to confirm your email");
      onSuccess(body.username);
    } catch {
      toast.error("Couldn't reach the server");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={MAX_USERNAME_LENGTH}
          required
        />
        {isRegister && (
          <p className="text-xs text-muted-foreground">This is the racer name everyone sees.</p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={isRegister ? "new-password" : "current-password"}
          minLength={isRegister ? MIN_PASSWORD_LENGTH : undefined}
          maxLength={MAX_PASSWORD_LENGTH}
          required
        />
        {isRegister && (
          <p className="text-xs text-muted-foreground">
            At least {MIN_PASSWORD_LENGTH} characters.
            {!EMAIL_ENABLED && " There's no password reset yet, so save it somewhere safe."}
          </p>
        )}
        {!isRegister && EMAIL_ENABLED && (
          // A new tab, because the editor's dialog sits over an unsaved track.
          <a
            href="/forgot-password"
            target="_blank"
            className="w-fit text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Forgot password?
          </a>
        )}
      </div>
      {isRegister && EMAIL_ENABLED && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email (optional)</Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            maxLength={MAX_EMAIL_LENGTH}
          />
          <p className="text-xs text-muted-foreground">
            Only used to reset a forgotten password. Without it, a lost password can&apos;t be recovered.
          </p>
        </div>
      )}
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "One moment…" : isRegister ? "Create account" : "Sign in"}
      </Button>
    </form>
  );
}
