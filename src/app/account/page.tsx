import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BackButton } from "@/components/ui/back-button";
import { VIEWER_ID_COOKIE } from "@/lib/anonymous-id";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { ClaimBrowserData, SignOutButton } from "@/modules/account/account-actions";
import { RecoveryEmail } from "@/modules/account/email-forms";
import { PublicNav } from "@/modules/track/public-nav";

export const metadata: Metadata = { title: "Account — TrackForge" };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const viewerId = (await cookies()).get(VIEWER_ID_COOKIE)?.value ?? "";
  const [laps, tracks, likes, browserLaps, browserLikes, racer, account, pending] = await Promise.all([
    prisma.lapRecord.count({ where: { userId: user.id } }),
    prisma.track.count({ where: { ownerId: user.id } }),
    prisma.like.count({ where: { userId: user.id } }),
    prisma.lapRecord.count({ where: { viewerId, userId: null } }),
    prisma.like.count({ where: { viewerId, userId: null } }),
    prisma.displayName.findUnique({ where: { viewerId }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: user.id }, select: { email: true } }),
    prisma.emailToken.findFirst({
      where: { userId: user.id, purpose: "confirm", expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { email: true },
    }),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 py-16">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <BackButton />
          <h1 className="min-w-0 break-words text-3xl font-semibold tracking-tight">{user.username}</h1>
        </div>
        <PublicNav current="/account" />
      </div>
      <dl className="grid grid-cols-3 gap-4">
        {[
          ["Lap records", laps],
          ["Tracks", tracks],
          ["Likes", likes],
        ].map(([label, count]) => (
          <div key={label} className="rounded-2xl border border-border/50 bg-card/80 p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold">{count}</dd>
          </div>
        ))}
      </dl>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">From this browser</h2>
        <ClaimBrowserData racerName={racer?.name ?? null} laps={browserLaps} likes={browserLikes} />
      </section>
      {process.env.EMAIL_ENABLED === "1" && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Password reset email</h2>
          <RecoveryEmail email={account?.email ?? null} pending={pending?.email ?? null} />
        </section>
      )}
      <div>
        <SignOutButton />
      </div>
    </div>
  );
}
