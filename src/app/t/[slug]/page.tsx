import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { safeParseTrackDocument } from "@/modules/track-format/validate";
import { estimateLapTimeMs } from "@/modules/track-format/estimate-lap-time";
import { PublicTrackActions } from "@/modules/track/public-track-actions";
import { TrackEngagement } from "@/modules/track/track-engagement";
import { Leaderboard, type LeaderboardOwnEntry } from "@/modules/track/leaderboard";
import { DIFFICULTY_LABELS } from "@/modules/track/difficulty-labels";
import { getViewer, isOwnRow, ownRows } from "@/lib/auth/viewer";
import { BackButton } from "@/components/ui/back-button";

const LEADERBOARD_TOP_N = 20;

interface PublicTrackPageProps {
  params: Promise<{ slug: string }>;
}

function formatEstimatedTime(ms: number | null): string {
  if (ms === null) return "—";
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export default async function PublicTrackPage({ params }: PublicTrackPageProps) {
  const { slug } = await params;
  // Explicit select: an unqualified findUnique pulls every column, which on
  // this public page means loading the track's editToken -- the bearer
  // secret that authorizes editing it -- into the render path of a page
  // anyone can open. It was never sent to the client, but the safe shape is
  // to not have it in hand at all rather than to rely on every future edit
  // of this file remembering not to pass it down.
  const track = await prisma.track.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      description: true,
      authorId: true,
      ownerId: true,
      isPublished: true,
      likeCount: true,
      document: true,
    },
  });
  if (!track) notFound();

  const parsed = safeParseTrackDocument(track.document);
  const estimatedLapTimeMs = parsed.success ? estimateLapTimeMs(parsed.data.track.cells) : null;
  const difficulty = parsed.success ? parsed.data.meta.difficulty : "beginner";

  const viewer = await getViewer();
  const ownsTrack = viewer.user !== null && track.ownerId === viewer.user.id;
  const [initialLike, comments, topLapRecords] = track.isPublished
    ? await Promise.all([
        prisma.like.findFirst({ where: { trackId: track.id, ...ownRows(viewer) }, select: { id: true } }),
        prisma.comment.findMany({
          where: { trackId: track.id },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.lapRecord.findMany({
          where: { trackId: track.id },
          orderBy: { timeMs: "asc" },
          take: LEADERBOARD_TOP_N,
          select: { displayName: true, timeMs: true, userId: true, viewerId: true },
        }),
      ])
    : [null, [], []];

  // Same "top N, plus your own entry even if it's outside that" shape as
  // the GET /leaderboard route (see its own comment) -- computed directly
  // here rather than via an internal fetch, since it's the same request's
  // Server Component render.
  let ownLapRecord: LeaderboardOwnEntry | null = null;
  if (track.isPublished && !topLapRecords.some((r) => isOwnRow(viewer, r))) {
    const mine = await prisma.lapRecord.findFirst({
      where: { trackId: track.id, ...ownRows(viewer) },
      select: { displayName: true, timeMs: true },
    });
    if (mine) {
      const rank = await prisma.lapRecord.count({
        where: { trackId: track.id, timeMs: { lt: mine.timeMs } },
      });
      ownLapRecord = { rank: rank + 1, displayName: mine.displayName, timeMs: mine.timeMs };
    }
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-6 px-6 py-16">
      <div className="flex items-center gap-3">
        <BackButton />
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
          <span>TrackForge</span>
          {!track.isPublished && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-400">
              Draft
            </span>
          )}
        </div>
      </div>

      <h1 className="animate-in fade-in slide-in-from-bottom-2 text-4xl font-semibold tracking-tight duration-500">
        {track.name}
      </h1>
      {track.description && (
        <p className="max-w-lg animate-in fade-in slide-in-from-bottom-2 text-muted-foreground duration-500">
          {track.description}
        </p>
      )}

      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div>
          <dt className="text-muted-foreground">Difficulty</dt>
          <dd className="font-medium">
            {DIFFICULTY_LABELS[difficulty] ?? difficulty}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Estimated lap</dt>
          <dd className="font-medium">{formatEstimatedTime(estimatedLapTimeMs)}</dd>
        </div>
      </dl>

      <PublicTrackActions slug={slug} name={track.name} isPublished={track.isPublished} ownsTrack={ownsTrack} />

      {track.isPublished && (
        // Plain <a>, not next/link -- see track-card.tsx's note.
        <a
          href={`/creator/${track.ownerId ?? track.authorId}`}
          className="w-fit text-sm text-muted-foreground hover:text-foreground"
        >
          More tracks by this creator →
        </a>
      )}

      {track.isPublished && (
        <Leaderboard
          entries={topLapRecords.map((r, i) => ({
            rank: i + 1,
            displayName: r.displayName,
            timeMs: r.timeMs,
            isViewer: isOwnRow(viewer, r),
          }))}
          own={ownLapRecord}
          signInNext={viewer.user ? null : `/t/${slug}`}
        />
      )}

      {track.isPublished && (
        <TrackEngagement
          slug={slug}
          username={viewer.user?.username ?? null}
          initialLiked={Boolean(initialLike)}
          initialLikeCount={track.likeCount}
          initialComments={comments.map((comment) => ({
            id: comment.id,
            displayName: comment.displayName,
            body: comment.body,
            createdAt: comment.createdAt.toISOString(),
          }))}
        />
      )}
    </div>
  );
}
