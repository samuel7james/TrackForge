import { NextResponse } from "next/server";
import { cookies } from "next/headers";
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

  const unclaimed = { viewerId: viewerId ?? "", userId: null };
  const [tracks, laps, likes] = await prisma.$transaction([
    prisma.track.updateMany({
      where: { id: { in: ownedIds }, ownerId: null },
      data: { ownerId: user.id },
    }),
    prisma.lapRecord.updateMany({ where: unclaimed, data: { userId: user.id } }),
    prisma.like.updateMany({ where: unclaimed, data: { userId: user.id } }),
  ]);

  return NextResponse.json({ tracks: tracks.count, laps: laps.count, likes: likes.count });
}
