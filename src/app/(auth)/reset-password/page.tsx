import type { Metadata } from "next";
import { AuthCard } from "@/modules/account/auth-card";
import { ResetPasswordForm } from "@/modules/account/email-forms";

export const metadata: Metadata = { title: "Choose a new password — TrackForge", robots: { index: false } };

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password">
      <ResetPasswordForm />
    </AuthCard>
  );
}
