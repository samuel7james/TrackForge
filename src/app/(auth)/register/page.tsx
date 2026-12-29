import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { VIEWER_ID_COOKIE } from "@/lib/anonymous-id";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { AuthForm } from "@/modules/account/auth-form";

export const metadata: Metadata = { title: "Create account — TrackForge" };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/account");
  // A browser that already races under a name gets that name filled in: it's
  // reserved for this browser, so nobody else could register it.
  const viewerId = (await cookies()).get(VIEWER_ID_COOKIE)?.value;
  const racer = viewerId
    ? await prisma.displayName.findUnique({ where: { viewerId }, select: { name: true } })
    : null;
  return <AuthForm mode="register" defaultUsername={racer?.name} />;
}
