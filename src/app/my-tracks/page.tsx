import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AUTHOR_ID_COOKIE } from "@/lib/anonymous-id";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { TrackCard } from "@/modules/track/track-card";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";
import { PublicNav } from "@/modules/track/public-nav";

// Signed in: every track the account owns, drafts included, on any device.
// Signed out: a browser that built tracks before accounts still gets its old
// public creator page.
export default async function MyTracksPage() {
  const user = await getCurrentUser();
  if (!user) {
    const authorId = (await cookies()).get(AUTHOR_ID_COOKIE)?.value;
    if (authorId) redirect(`/creator/${authorId}`);
  }
  const tracks = user
    ? await prisma.track.findMany({
        where: { ownerId: user.id },
        orderBy: { updatedAt: "desc" },
        select: {
          slug: true,
          name: true,
          description: true,
          tags: true,
          playCount: true,
          likeCount: true,
          difficulty: true,
          isPublished: true,
        },
      })
    : [];
  const sections = [
    { title: "Published", tracks: tracks.filter((track) => track.isPublished) },
    { title: "Drafts", tracks: tracks.filter((track) => !track.isPublished) },
  ].filter((section) => section.tracks.length > 0);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-16">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <BackButton />
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              TrackForge
            </span>
            <h1 className="text-3xl font-semibold tracking-tight">My tracks</h1>
          </div>
        </div>
        <PublicNav current="/my-tracks" />
      </div>
      {sections.map((section) => (
        <section key={section.title} className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-muted-foreground">{section.title}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {section.tracks.map((track, index) => (
              <TrackCard key={track.slug} track={track} index={index} />
            ))}
          </div>
        </section>
      ))}
      {tracks.length === 0 && (
        <div className="flex flex-col items-center gap-4 py-16 text-center text-muted-foreground">
          <p>
            {user
              ? "No tracks in your account yet. Built some before you signed up? Add them on the Account page."
              : "Sign in to see your tracks on any device."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button nativeButton={false} render={<Link href="/editor/new" />}>
              Create a track
            </Button>
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href={user ? "/account" : "/login?next=/my-tracks"} />}
            >
              {user ? "Account" : "Sign in"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
