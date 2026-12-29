import type { Metadata } from "next";
import { AuthCard } from "@/modules/account/auth-card";
import { ForgotPasswordForm } from "@/modules/account/email-forms";

export const metadata: Metadata = { title: "Forgot your password? — TrackForge", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Forgot your password?">
      <ForgotPasswordForm />
    </AuthCard>
  );
}
