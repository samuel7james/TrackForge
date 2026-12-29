import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/session";
import { createLapSessionToken } from "@/lib/lap-session";
import { checkRateLimit } from "@/lib/rate-limit";
import { rateLimitKey } from "@/lib/client-ip";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 30;

// Opens a race session: the engine calls this as it starts up, and hands
// the token back with any lap time it later submits. The token carries the
// server's own timestamp, which is what lets the submission route tell a
// lap that took real time from one that was posted instantly.
//
// Deliberately cheap and side-effect free -- it writes nothing, so handing
// one out to a caller who never races costs a signature and nothing else.
export async function POST(request: Request, { params }: RouteContext) {
  const { slug } = await params;
  const user = await getCurrentUser();

  if (!checkRateLimit(rateLimitKey(request, "lap-session", user?.id ?? "shared"), RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX)) {
    return NextResponse.json({ error: "Too many requests — slow down." }, { status: 429 });
  }

  const track = await prisma.track.findUnique({ where: { slug }, select: { id: true } });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  // Whether the record this browser says its best lap became still exists.
  // Ghosts and best laps live only in the racer's own browser, so this is the
  // only way an admin's delete can ever reach them (see engine-core.ts, which
  // drops them on a false). Asked by record id, not by who is signed in,
  // because deleting an account signs its player out. Null when not asked.
  const body = await request.json().catch(() => null);
  const recordId = typeof body?.recordId === "string" && /^[a-z0-9]{1,40}$/.test(body.recordId) ? body.recordId : null;
  const hasRecord =
    recordId === null ? null : (await prisma.lapRecord.count({ where: { id: recordId, trackId: track.id } })) > 0;

  // Signed-out drivers can race but not post times, so there's no token to
  // give them.
  if (!user) return NextResponse.json({ token: null, hasRecord });

  try {
    return NextResponse.json({
      token: createLapSessionToken(slug, user.id),
      hasRecord,
    });
  } catch {
    // ADMIN_SESSION_SECRET missing -- see lap-session.ts. Surfaced rather
    // than 500'd, and the submission route fails closed on its own.
    return NextResponse.json({ error: "Server isn't configured for lap sessions" }, { status: 500 });
  }
}
