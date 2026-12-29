import type { Metadata } from "next";
import { AuthCard } from "@/modules/account/auth-card";
import { ConfirmEmailButton } from "@/modules/account/email-forms";

export const metadata: Metadata = { title: "Confirm your email — TrackForge", robots: { index: false } };

export default function ConfirmEmailPage() {
  return (
    <AuthCard title="Confirm your email">
      <ConfirmEmailButton />
    </AuthCard>
  );
}
