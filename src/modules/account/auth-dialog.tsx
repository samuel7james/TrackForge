"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AuthForm, type AuthMode } from "./auth-form";

// Signing in without leaving the page. The editor needs this: an unsaved
// track lives only in memory, so sending its builder to /login would lose it.
export function AuthDialog({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (username: string) => void;
}) {
  const [mode, setMode] = useState<AuthMode>("register");
  const isRegister = mode === "register";
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isRegister ? "Create an account to save" : "Sign in to save"}</DialogTitle>
          <DialogDescription>
            Your track is still here. It saves as soon as you&apos;re signed in, and you can open it on
            any device.
          </DialogDescription>
        </DialogHeader>
        <AuthForm key={mode} mode={mode} onSuccess={onSuccess} />
        <Button variant="link" type="button" onClick={() => setMode(isRegister ? "login" : "register")}>
          {isRegister ? "Already have an account? Sign in" : "New here? Create an account"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
