import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthForm } from "@/modules/account/auth-form";

export const metadata: Metadata = { title: "Sign in — TrackForge" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/account");
  return <AuthForm mode="login" />;
}
