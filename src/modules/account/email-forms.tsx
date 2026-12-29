"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_EMAIL_LENGTH } from "@/lib/auth/email";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/username";

/** Posts, and shows any failure as a toast. */
function usePost(path: string) {
  const [isBusy, setIsBusy] = useState(false);
  const post = async (body: object): Promise<boolean> => {
    setIsBusy(true);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return true;
      toast.error((await res.json().catch(() => null))?.error ?? "Something went wrong");
    } catch {
      toast.error("Couldn't reach the server");
    } finally {
      setIsBusy(false);
    }
    return false;
  };
  return { isBusy, post };
}

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={id} required {...props} />
    </div>
  );
}

const linkToken = () => window.location.hash.slice(1);
const value = (e: React.FormEvent<HTMLFormElement>, name: string) =>
  String(new FormData(e.currentTarget).get(name) ?? "");

export function ForgotPasswordForm() {
  const { isBusy, post } = usePost("/api/auth/forgot-password");
  const [isSent, setIsSent] = useState(false);
  if (isSent) {
    return (
      <p className="text-sm text-muted-foreground">
        If an account has that email confirmed, a reset link is on its way. It works for 1 hour. Check
        your spam folder too.
      </p>
    );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await post({ email: value(e, "email") })) setIsSent(true);
      }}
    >
      <p className="text-sm text-muted-foreground">
        Enter the email you confirmed for your account and we&apos;ll send you a reset link.
      </p>
      <Field id="email" label="Email" type="email" autoComplete="email" maxLength={MAX_EMAIL_LENGTH} />
      <Button type="submit" disabled={isBusy}>
        {isBusy ? "One moment…" : "Send reset link"}
      </Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const { isBusy, post } = usePost("/api/auth/reset-password");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await post({ token: linkToken(), password: value(e, "password") })) router.replace("/account");
      }}
    >
      <Field
        id="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
      />
      <p className="text-xs text-muted-foreground">
        At least {MIN_PASSWORD_LENGTH} characters. This signs you out on your other devices.
      </p>
      <Button type="submit" disabled={isBusy}>
        {isBusy ? "One moment…" : "Set new password"}
      </Button>
      <Link href="/forgot-password" className="text-center text-sm underline underline-offset-4">
        Send me a new link
      </Link>
    </form>
  );
}

export function ConfirmEmailButton() {
  const { isBusy, post } = usePost("/api/auth/email/confirm");
  const [isDone, setIsDone] = useState(false);
  if (isDone) {
    return (
      <>
        <p className="text-sm text-muted-foreground">
          Email confirmed. You can use it if you ever forget your password.
        </p>
        <Button nativeButton={false} render={<a href="/account" />}>
          Go to my account
        </Button>
      </>
    );
  }
  return (
    <Button disabled={isBusy} onClick={async () => setIsDone(await post({ token: linkToken() }))}>
      {isBusy ? "One moment…" : "Confirm email"}
    </Button>
  );
}

export function RecoveryEmail({ email, pending }: { email: string | null; pending: string | null }) {
  const router = useRouter();
  const { isBusy, post } = usePost("/api/auth/email");
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <p className="break-words text-sm text-muted-foreground">
        {email ? (
          <>
            Reset links go to <strong className="text-foreground">{email}</strong>.
          </>
        ) : (
          "Without a confirmed email, a forgotten password can't be reset. It's only used for that, and never shown to anyone else."
        )}
        {pending && (
          <>
            {" "}
            Open the link we sent to <strong className="text-foreground">{pending}</strong> to confirm it.
          </>
        )}
      </p>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (!(await post({ email: value(e, "email"), password: value(e, "current-password") }))) return;
          form.reset();
          toast.success("Check your inbox for a confirmation link");
          router.refresh();
        }}
      >
        <Field id="email" label={email ? "New email" : "Email"} type="email" autoComplete="email" maxLength={MAX_EMAIL_LENGTH} />
        <Field id="current-password" label="Your password" type="password" autoComplete="current-password" maxLength={MAX_PASSWORD_LENGTH} />
        <Button type="submit" variant="outline" disabled={isBusy}>
          {isBusy ? "One moment…" : "Send confirmation link"}
        </Button>
      </form>
    </div>
  );
}
