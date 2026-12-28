import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { safeParseTrackDocument } from "@/modules/track-format/validate";
import { DEFAULT_TRACK_NAME } from "@/modules/track-format/schema";
import { isAdminSessionValid } from "@/lib/admin-auth";
import { timingSafeStringEqual } from "@/lib/timing-safe-compare";
import { checkRateLimit } from "@/lib/rate-limit";
import { rateLimitKey } from "@/lib/client-ip";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 30;

// The one place "prevent invalid tracks from being published" (from the
// project brief) is actually enforced -- the disabled Publish button
// client-side is only a UX nicety, not a security boundary, in an
// auth-free system anyone can POST here directly.
//
// Deliberately minimal for the tile-based format: a finish cell (so
// LapTimer actually activates -- see its own `enabled` check, the same
// condition) and more than one cell total (so a lone finish tile with
// nothing built around it doesn't count as a track). A fuller connectivity
// validator (are all cells actually reachable from the finish) is a
// reasonable follow-up, not attempted here.
export async function POST(request: Request, { params }: RouteContext) {
  const { slug } = await params;
  // Bound how fast editToken guesses can be thrown at this route. Unlike
  // the PATCH route it had no limit at all, so it was the one unmetered
  // place to grind the token. Keyed on the caller (slug as the local-dev
  // fallback).
  if (!checkRateLimit(rateLimitKey(request, "publish", slug), RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX)) {
    return NextResponse.json({ error: "Too many requests — slow down." }, { status: 429 });
  }

  const isAdmin = await isAdminSessionValid();
  const editToken = request.headers.get("x-edit-token");
  if (!isAdmin && !editToken) {
    return NextResponse.json({ error: "Missing edit token" }, { status: 401 });
  }

  const track = await prisma.track.findUnique({ where: { slug } });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }
  // Constant-time, matching the PATCH route -- a plain !== short-circuits on
  // the first differing byte and leaks, through response timing, how much of
  // the token was right.
  if (!isAdmin && !timingSafeStringEqual(track.editToken, editToken ?? "")) {
    return NextResponse.json({ error: "Invalid edit token" }, { status: 403 });
  }

  const parsed = safeParseTrackDocument(track.document);
  if (!parsed.success) {
    return NextResponse.json({ error: "Track data is corrupted" }, { status: 500 });
  }

  const issues: { code: string; message: string }[] = [];
  const cells = parsed.data.track.cells;
  if (!cells.some((c) => c[2] === "track-finish")) {
    issues.push({ code: "no-finish", message: "Track needs a finish line" });
  }
  if (cells.length < 2) {
    issues.push({ code: "too-short", message: "Track needs more than just the finish line" });
  }

  // Every brand-new track starts out named "Untitled Track" (see
  // createEmptyTrackDocument) -- checked and rejected before the
  // uniqueness query below, not folded into it, because whoever published
  // first under that placeholder would otherwise silently block every
  // other person who also didn't bother renaming, with a "duplicate name"
  // message that doesn't explain why. This is the actionable version of
  // that same requirement.
  if (track.name.trim().toLowerCase() === DEFAULT_TRACK_NAME.toLowerCase()) {
    issues.push({ code: "default-name", message: "Give your track a name before publishing" });
  } else {
    // Checked at publish time, not on every save -- a hard uniqueness rule
    // on every autosave would make it impossible for a second draft to even
    // exist before it's renamed. Publishing is the point a name actually
    // becomes publicly visible, so that's where "no one else can have this
    // name" gets enforced. Case-insensitive so "Sunny Circuit" and "sunny
    // circuit" don't coexist as confusingly near-duplicates.
    const nameConflict = await prisma.track.findFirst({
      where: {
        id: { not: track.id },
        isPublished: true,
        name: { equals: track.name, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (nameConflict) {
      issues.push({ code: "duplicate-name", message: "Another published track already has this name" });
    }
  }

  if (issues.length > 0) {
    return NextResponse.json(
      { error: "Track is not ready to publish", issues },
      { status: 422 }
    );
  }

  const updated = await prisma.track.update({
    where: { slug },
    data: { isPublished: true },
  });

  return NextResponse.json({ ok: true, isPublished: updated.isPublished });
}
