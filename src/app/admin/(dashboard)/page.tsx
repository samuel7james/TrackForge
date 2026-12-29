// Plain <a> for every /t/[slug] link below rather than next/link, the same
// choice track-card.tsx documents: next/link prefetches the target and
// serves that snapshot on click. This page's whole purpose is deleting
// things, and the prefetch happens when the table renders -- before the
// delete -- so a moderated lap time or comment would still be sitting there
// on the track page the moment an admin clicked through to check their own
// work. A full navigation always reads current data.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { verifyAdminSessionToken, ADMIN_SESSION_COOKIE } from "@/lib/admin-auth";
import { formatLapTime } from "@/modules/game-engine/lap-timer";
import { DIFFICULTY_LABELS } from "@/modules/track/difficulty-labels";
import { AdminTrackActions } from "./admin-track-actions";
import { AdminCommentActions } from "./admin-comment-actions";
import { AdminPlayerActions } from "./admin-player-actions";
import { AdminLapTimeActions } from "./admin-laptime-actions";
import { AdminLikeActions } from "./admin-like-actions";
import { LogoutButton } from "./logout-button";

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Every content type in the schema, one list each: tracks (full detail --
// description/tags/difficulty/comment+lap+save counts), players (every
// claimed racer name, merged with their race count/best time), lap times
// (site-wide, fastest first), likes, comments. Track/lap-time moderation
// mirrors what an owner already has (see /api/tracks/[slug]/laptimes/[id]),
// exercised site-wide instead of per-track; player deletion and comment
// deletion have no owner-facing equivalent at all, admin-only. No
// search/filter, no pagination beyond a fixed cap -- not
// needed at this scale yet.
export default async function AdminDashboardPage() {
  // Guard here, not only in the (dashboard) layout. A redirect() thrown
  // from the layout does NOT stop this page's Server Component from
  // executing: the layout and page render in parallel, so the queries
  // below still ran and their results were serialized into the response's
  // RSC payload (and into the body that accompanies the 307). A browser
  // obeyed the redirect and showed the login screen, but a raw
  // fetch/curl -- or a request carrying the RSC header -- received the
  // full dashboard: every player name, viewerId, draft slug, comment and
  // lap time. Throwing the redirect *before* any prisma call runs means an
  // unauthenticated request fetches and serializes nothing. The layout
  // guard stays as the user-facing redirect; this is the data boundary.
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  if (!verifyAdminSessionToken(token)) {
    redirect("/admin/login");
  }

  const [
    trackCount,
    publishedCount,
    playAndLikeTotals,
    commentCount,
    lapRecordCount,
    likeCount,
    tracks,
    comments,
    likes,
    players,
    lapStats,
    lapTimes,
    accounts,
  ] = await Promise.all([
    prisma.track.count(),
    prisma.track.count({ where: { isPublished: true } }),
    prisma.track.aggregate({ _sum: { playCount: true, likeCount: true } }),
    prisma.comment.count(),
    prisma.lapRecord.count(),
    prisma.like.count(),
    prisma.track.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        slug: true,
        name: true,
        description: true,
        tags: true,
        difficulty: true,
        authorId: true,
        owner: { select: { username: true } },
        isPublished: true,
        playCount: true,
        likeCount: true,
        createdAt: true,
        _count: { select: { comments: true, lapRecords: true, versions: true } },
      },
    }),
    prisma.comment.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        displayName: true,
        body: true,
        createdAt: true,
        track: { select: { slug: true, name: true } },
      },
    }),
    prisma.like.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        viewerId: true,
        user: { select: { username: true } },
        createdAt: true,
        track: { select: { slug: true, name: true } },
      },
    }),
    // Names claimed before accounts existed, with their unclaimed laps.
    prisma.displayName.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    // Per-viewer race count + best time, merged into `players` below by
    // viewerId -- Prisma has no way to join this directly into the
    // findMany above.
    prisma.lapRecord.groupBy({ by: ["viewerId"], where: { userId: null }, _count: { _all: true }, _min: { timeMs: true } }),
    // Every lap time site-wide, fastest first -- a flat cross-track view
    // rather than nested under each track/player row, simplest way to see
    // "every lap time" at a glance.
    prisma.lapRecord.findMany({
      orderBy: { timeMs: "asc" },
      take: 200,
      select: {
        id: true,
        displayName: true,
        timeMs: true,
        updatedAt: true,
        track: { select: { slug: true, name: true } },
      },
    }),
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        username: true,
        createdAt: true,
        _count: { select: { tracks: true, lapRecords: true, likes: true, comments: true } },
      },
    }),
  ]);

  const lapStatsByViewer = new Map(lapStats.map((s) => [s.viewerId, s]));

  const stats = [
    { label: "Tracks", value: trackCount },
    { label: "Published", value: publishedCount },
    { label: "Total plays", value: playAndLikeTotals._sum.playCount ?? 0 },
    { label: "Likes", value: likeCount },
    { label: "Comments", value: commentCount },
    { label: "Accounts", value: accounts.length },
    { label: "Lap records", value: lapRecordCount },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-16">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            TrackForge
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
        </div>
        <LogoutButton />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-lg border border-border/50 p-3">
            <div className="text-2xl font-semibold tabular-nums">{stat.value}</div>
            <div className="text-xs text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Tracks ({tracks.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border/50">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">Name</th>
                <th className="p-3 font-medium">Author</th>
                <th className="p-3 font-medium">Difficulty</th>
                <th className="p-3 font-medium">Status</th>
                <th className="p-3 font-medium">Plays</th>
                <th className="p-3 font-medium">Likes</th>
                <th className="p-3 font-medium">Comments</th>
                <th className="p-3 font-medium">Laps</th>
                <th className="p-3 font-medium">Saves</th>
                <th className="p-3 font-medium">Created</th>
                <th className="p-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tracks.map((track) => (
                <tr key={track.slug} className="border-b border-border/30 last:border-0 align-top">
                  <td className="p-3">
                    <a href={`/t/${track.slug}`} className="font-medium hover:underline">
                      {track.name}
                    </a>
                    {track.description && (
                      <p className="mt-0.5 max-w-xs text-xs text-muted-foreground">
                        {track.description}
                      </p>
                    )}
                    {track.tags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {track.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-muted px-1.5 py-0.5 text-[0.65rem] text-muted-foreground"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">
                    {track.owner?.username ?? track.authorId.slice(0, 8)}
                  </td>
                  <td className="p-3 text-muted-foreground">
                    {DIFFICULTY_LABELS[track.difficulty] ?? track.difficulty}
                  </td>
                  <td className="p-3 text-muted-foreground">
                    {track.isPublished ? "Published" : "Draft"}
                  </td>
                  <td className="p-3 tabular-nums text-muted-foreground">{track.playCount}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{track.likeCount}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{track._count.comments}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{track._count.lapRecords}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{track._count.versions}</td>
                  <td className="p-3 text-muted-foreground">{formatDate(track.createdAt)}</td>
                  <td className="p-3">
                    <AdminTrackActions slug={track.slug} isPublished={track.isPublished} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Accounts ({accounts.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border/50">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">Username</th>
                <th className="p-3 font-medium">Tracks</th>
                <th className="p-3 font-medium">Laps</th>
                <th className="p-3 font-medium">Likes</th>
                <th className="p-3 font-medium">Comments</th>
                <th className="p-3 font-medium">Joined</th>
                <th className="p-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr key={account.id} className="border-b border-border/30 last:border-0">
                  <td className="p-3 font-medium">{account.username}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{account._count.tracks}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{account._count.lapRecords}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{account._count.likes}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{account._count.comments}</td>
                  <td className="p-3 text-muted-foreground">{formatDate(account.createdAt)}</td>
                  <td className="p-3">
                    <AdminPlayerActions id={account.id} kind="account" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Players from before accounts ({players.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border/50">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">Name</th>
                <th className="p-3 font-medium">Viewer ID</th>
                <th className="p-3 font-medium">Races</th>
                <th className="p-3 font-medium">Best lap</th>
                <th className="p-3 font-medium">Claimed</th>
                <th className="p-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {players.map((player) => {
                const stat = lapStatsByViewer.get(player.viewerId);
                return (
                  <tr key={player.viewerId} className="border-b border-border/30 last:border-0">
                    <td className="p-3 font-medium">{player.name}</td>
                    <td className="p-3 font-mono text-xs text-muted-foreground">
                      {player.viewerId.slice(0, 8)}
                    </td>
                    <td className="p-3 tabular-nums text-muted-foreground">
                      {stat?._count._all ?? 0}
                    </td>
                    <td className="p-3 tabular-nums text-muted-foreground">
                      {stat?._min.timeMs ? formatLapTime(stat._min.timeMs / 1000) : "—"}
                    </td>
                    <td className="p-3 text-muted-foreground">{formatDate(player.createdAt)}</td>
                    <td className="p-3">
                      <AdminPlayerActions id={player.id} kind="player" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Lap times ({lapTimes.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border/50">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">Player</th>
                <th className="p-3 font-medium">Track</th>
                <th className="p-3 font-medium">Time</th>
                <th className="p-3 font-medium">Updated</th>
                <th className="p-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {lapTimes.map((lap) => (
                <tr key={lap.id} className="border-b border-border/30 last:border-0">
                  <td className="p-3 font-medium">{lap.displayName}</td>
                  <td className="p-3">
                    <a href={`/t/${lap.track.slug}`} className="hover:underline">
                      {lap.track.name}
                    </a>
                  </td>
                  <td className="p-3 tabular-nums text-muted-foreground">
                    {formatLapTime(lap.timeMs / 1000)}
                  </td>
                  <td className="p-3 text-muted-foreground">{formatDate(lap.updatedAt)}</td>
                  <td className="p-3">
                    <AdminLapTimeActions id={lap.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Likes ({likes.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border/50">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">Player</th>
                <th className="p-3 font-medium">Track</th>
                <th className="p-3 font-medium">Date</th>
                <th className="p-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {likes.map((like) => (
                <tr key={like.id} className="border-b border-border/30 last:border-0">
                  <td className="p-3 font-mono text-xs text-muted-foreground">
                    {like.user?.username ?? like.viewerId.slice(0, 8)}
                  </td>
                  <td className="p-3">
                    <a href={`/t/${like.track.slug}`} className="hover:underline">
                      {like.track.name}
                    </a>
                  </td>
                  <td className="p-3 text-muted-foreground">{formatDate(like.createdAt)}</td>
                  <td className="p-3">
                    <AdminLikeActions id={like.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Comments ({comments.length})</h2>
        <ul className="flex flex-col gap-2">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-border/50 p-3 text-sm"
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{comment.displayName}</span>
                  <span>on</span>
                  <a href={`/t/${comment.track.slug}`} className="hover:underline">
                    {comment.track.name}
                  </a>
                  <span>{formatDate(comment.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap text-muted-foreground">{comment.body}</p>
              </div>
              <AdminCommentActions id={comment.id} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
