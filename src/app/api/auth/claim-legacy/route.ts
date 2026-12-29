import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { VIEWER_ID_COOKIE } from "@/lib/anonymous-id";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";
import { timingSafeStringEqual } from "@/lib/timing-safe-compare";

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 10;
const MAX_TRACKS = 200;

function parseTracks(raw: unknown): Map<string, string> {
  const tokens = new Map<string, string>();
  if (!Array.isArray(raw)) return tokens;
  for (const entry of raw.slice(0, MAX_TRACKS)) {
    const { slug, editToken } = (entry ?? {}) as { slug?: unknown; editToken?: unknown };
    if (typeof slug === "string" && typeof editToken === "string" && !slug.includes("\0")) {
      tokens.set(slug, editToken);
    }
  }
  return tokens;
}

// Moves what this browser made anonymously onto the signed-in account.
//
// Laps and likes are proved by the viewer cookie, which is HttpOnly and
// never appears in any public response. Tracks are NOT proved by the author
// cookie: authorId is published in every /creator/[authorId] URL, so anyone
// could copy one into a cookie and take over that creator's tracks. The
// per-track editToken is the credential that always meant ownership.
//
// Only ever fills in rows with no owner yet, so repeating it is harmless
// and it can't move anything from one account to another.
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!checkRateLimit(`claim-legacy:${user.id}`, RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX)) {
    return NextResponse.json({ error: "Too many requests — slow down." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const tokens = parseTracks(body?.tracks);
  const viewerId = (await cookies()).get(VIEWER_ID_COOKIE)?.value;

  const candidates = await prisma.track.findMany({
    where: { slug: { in: [...tokens.keys()] }, ownerId: null },
    select: { id: true, slug: true, editToken: true },
  });
  const ownedIds = candidates
    .filter((t) => timingSafeStringEqual(t.editToken, tokens.get(t.slug) ?? ""))
    .map((t) => t.id);

  try {
    const claimed = await prisma.$transaction(async (tx) => {
      const tracks = await tx.track.updateMany({
        where: { id: { in: ownedIds }, ownerId: null },
        data: { ownerId: user.id },
      });
      if (!viewerId) return { tracks: tracks.count, laps: 0, likes: 0 };
      const unclaimed = { viewerId, userId: null };

      // An account holds one lap and one like per track, so where it already
      // has its own, the browser's row is merged in rather than moved.
      const [laps, likes] = await Promise.all([
        tx.lapRecord.findMany({ where: unclaimed, select: { id: true, trackId: true, timeMs: true } }),
        tx.like.findMany({ where: unclaimed, select: { id: true, trackId: true } }),
      ]);
      const trackIds = [...laps, ...likes].map((row) => row.trackId);
      const mine = { userId: user.id, trackId: { in: trackIds } };
      const [myLaps, myLikes] = await Promise.all([
        tx.lapRecord.findMany({ where: mine, select: { id: true, trackId: true, timeMs: true } }),
        tx.like.findMany({ where: mine, select: { trackId: true } }),
      ]);

      // The faster of the two laps wins.
      const myLapByTrack = new Map(myLaps.map((lap) => [lap.trackId, lap]));
      const duplicateLaps = laps.filter((lap) => myLapByTrack.has(lap.trackId));
      for (const lap of duplicateLaps) {
        const own = myLapByTrack.get(lap.trackId)!;
        if (lap.timeMs < own.timeMs) {
          await tx.lapRecord.update({ where: { id: own.id }, data: { timeMs: lap.timeMs } });
        }
      }
      await tx.lapRecord.deleteMany({ where: { id: { in: duplicateLaps.map((lap) => lap.id) } } });

      const likedTracks = new Set(myLikes.map((like) => like.trackId));
      const duplicateLikes = likes.filter((like) => likedTracks.has(like.trackId));
      await tx.like.deleteMany({ where: { id: { in: duplicateLikes.map((like) => like.id) } } });
      await tx.track.updateMany({
        where: { id: { in: duplicateLikes.map((like) => like.trackId) } },
        data: { likeCount: { decrement: 1 } },
      });

      await tx.lapRecord.updateMany({
        where: unclaimed,
        data: { userId: user.id, displayName: user.username },
      });
      await tx.like.updateMany({ where: unclaimed, data: { userId: user.id } });
      return { tracks: tracks.count, laps: laps.length, likes: likes.length };
    });
    return NextResponse.json(claimed);
  } catch (error) {
    // The account set a lap or like on one of these tracks mid-claim, so the
    // whole claim rolled back. Trying again sees that row and merges it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code)) {
      return NextResponse.json({ error: "Something changed while adding these. Try again." }, { status: 409 });
    }
    throw error;
  }
}
