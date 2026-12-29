import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { AUTHOR_ID_COOKIE } from "@/lib/anonymous-id";
import { getCurrentUser } from "@/lib/auth/session";
import { TrackCard } from "@/modules/track/track-card";
import { PublicNav } from "@/modules/track/public-nav";
import { BackButton } from "@/components/ui/back-button";

interface CreatorPageProps {
  params: Promise<{ authorId: string }>;
}

// Addressed by an account id, or by the browser id of a creator from before
// accounts. Both are public, not secrets, so this only ever lists PUBLISHED
// tracks, even for the page's own author -- drafts are on /my-tracks, which
// checks the session.
export default async function CreatorPage({ params }: CreatorPageProps) {
  const { authorId } = await params;
  const viewerAuthorId = (await cookies()).get(AUTHOR_ID_COOKIE)?.value;
  const [account, currentUser] = await Promise.all([
    prisma.user.findUnique({ where: { id: authorId }, select: { username: true } }),
    getCurrentUser(),
  ]);
  const isOwnPage = currentUser?.id === authorId || viewerAuthorId === authorId;

  const tracks = await prisma.track.findMany({
    where: { OR: [{ authorId }, { ownerId: authorId }], isPublished: true },
    orderBy: { createdAt: "desc" },
    select: {
      slug: true,
      name: true,
      description: true,
      tags: true,
      playCount: true,
      likeCount: true,
      difficulty: true,
    },
  });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-16">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <BackButton />
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              TrackForge
            </span>
            <h1 className="text-3xl font-semibold tracking-tight">
              {isOwnPage ? "Your tracks" : `Tracks by ${account?.username ?? authorId.slice(0, 8)}`}
            </h1>
          </div>
        </div>
        <PublicNav current={isOwnPage ? "/my-tracks" : undefined} />
      </div>

      {tracks.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          {isOwnPage
            ? "You haven't published any tracks yet."
            : "This creator hasn't published any tracks yet."}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tracks.map((track, index) => (
            <TrackCard key={track.slug} track={track} index={index} />
          ))}
        </div>
      )}
    </div>
  );
}
