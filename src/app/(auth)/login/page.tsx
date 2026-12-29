import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/safe-next-path";
import { AuthPage } from "@/modules/account/auth-page";

export const metadata: Metadata = { title: "Sign in — TrackForge" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if (await getCurrentUser()) redirect(next ?? "/account");
  return <AuthPage mode="login" next={next} />;
}
