import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { safeParseTrackDocument } from "@/modules/track-format/validate";
import { computeTrackDifficulty } from "@/modules/track-format/auto-difficulty";
import { isAdminSessionValid } from "@/lib/admin-auth";
import { timingSafeStringEqual } from "@/lib/timing-safe-compare";
import { checkRateLimit } from "@/lib/rate-limit";
import { rateLimitKey } from "@/lib/client-ip";
import { DAILY_CHALLENGE_SLUG } from "@/lib/daily-challenge-slug";
import { getOrCreateDailyChallenge } from "@/server/daily-challenge";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
// Autosave debounces at 4s (use-autosave.ts), so even continuous editing
// tops out near 75 saves per window -- this leaves 2x headroom over that
// while still bounding how fast one track can be written to.
const RATE_LIMIT_MAX = 150;

// Every save writes a full copy of the document into TrackVersion, and
// autosave fires every few seconds while editing -- left unbounded, a
// single afternoon of editing one track quietly accumulates hundreds of
// multi-KB rows that nothing ever reads (the version-history UI is still
// unbuilt). Keeping a bounded window of recent saves preserves what that
// feature would actually want while capping the storage cost per track.
const MAX_VERSIONS_PER_TRACK = 20;

// Order-independent -- the editor can rebuild the cells array in a
// different order without the layout actually changing (e.g. re-tiling
// over the same footprint), so this compares the set of placed cells, not
// array position.
function cellsChanged(oldCells: unknown[], newCells: unknown[]): boolean {
  if (oldCells.length !== newCells.length) return true;
  const normalize = (cells: unknown[]) => cells.map((c) => JSON.stringify(c)).sort();
  const a = normalize(oldCells);
  const b = normalize(newCells);
  return a.some((v, i) => v !== b[i]);
}

// Public read — anyone can view a track's current document (also what
// Milestone 3's published track pages will use).
export async function GET(_request: Request, { params }: RouteContext) {
  const { slug } = await params;

  // The daily rollover is lazy, and /challenge used to be the only thing
  // that triggered it -- but the Play button leads to /editor/daily-challenge,
  // which loads its document straight through this route. So anyone opening
  // that link (a bookmark, a stale tab) before the day's first visit to
  // /challenge would be handed *yesterday's* layout, race it, and then have
  // the time deleted out from under them the moment the rollover finally
  // fired and wiped the previous day's leaderboard. Rolling over here means
  // every entry point sees the same current track.
  if (slug === DAILY_CHALLENGE_SLUG) {
    await getOrCreateDailyChallenge();
  }
  // Selected explicitly rather than fetching the whole row: this is the
  // public read, and the row carries the editToken that authorizes writing
  // to it. The response below already picks fields by hand, but keeping the
  // secret out of the query means a future edit here can't leak it by
  // spreading the object.
  const track = await prisma.track.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      document: true,
      isPublished: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: track.id,
    slug: track.slug,
    name: track.name,
    description: track.description,
    document: track.document,
    isPublished: track.isPublished,
    createdAt: track.createdAt,
    updatedAt: track.updatedAt,
  });
}

// Edit-token guarded — the token is a bearer secret returned once at
// creation and kept client-side (localStorage), never derived from slug/id.
// A valid admin session bypasses the token entirely, so the admin can fix up
// any track (not just their own) without ever holding its editToken.
export async function PATCH(request: Request, { params }: RouteContext) {
  const { slug } = await params;

  // The daily challenge is system-generated and system-owned: nobody, admin
  // included, edits it through here. Blocked because this route writes
  // `tags` from document.meta.tags -- which is empty on a generated
  // document -- so a single successful PATCH would erase the day and
  // generator tags that mark which IST day the track belongs to (see
  // server/daily-challenge.ts), and the very next visit would decide it was
  // stale and roll a brand new random layout mid-day.
  //
  // Only an admin could ever reach that, since no client is given this
  // track's editToken, but "only the operator can accidentally destroy it"
  // isn't a guarantee worth relying on.
  if (slug === DAILY_CHALLENGE_SLUG) {
    return NextResponse.json(
      { error: "The daily challenge is generated automatically and can't be edited" },
      { status: 403 }
    );
  }

  const isAdmin = await isAdminSessionValid();
  const editToken = request.headers.get("x-edit-token");
  if (!isAdmin && !editToken) {
    return NextResponse.json({ error: "Missing edit token" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = safeParseTrackDocument(body?.document);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid track document" }, { status: 400 });
  }
  const difficulty = computeTrackDifficulty(parsed.data.track.cells);
  // Force the embedded meta.slug to this row's real slug. The client sends
  // the whole document, so meta.slug was attacker-controlled and could be
  // set to another track's slug; nothing authoritative reads it (the row's
  // own `slug` column is the source of truth), but keeping a document that
  // claims to be a different track invites client-side confusion -- the
  // localStorage edit-token key is slug-derived, for one. Pin it here.
  const document = { ...parsed.data, meta: { ...parsed.data.meta, difficulty, slug } };

  const existing = await prisma.track.findUnique({
    where: { slug },
    select: { id: true, editToken: true, document: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }
  // Constant-time -- a plain !== short-circuits on the first wrong byte, so
  // response timing would leak how much of the token was correct.
  if (!isAdmin && !timingSafeStringEqual(existing.editToken, editToken ?? "")) {
    return NextResponse.json({ error: "Invalid edit token" }, { status: 403 });
  }

  // Rate-limit AFTER authorization, and key it on the caller (network
  // address, slug as the local-dev fallback), not on the slug alone.
  // Keyed on the public slug and checked before auth, as it was, a stranger
  // who read the slug off the track's public page could spend the whole
  // save budget with unauthenticated requests and lock the real owner out
  // of saving -- a trivial denial of service. Now only an authorized editor
  // can consume the budget, and two editors of different tracks never share
  // one. The cap still bounds how fast one track can be written.
  if (!checkRateLimit(rateLimitKey(request, `track-update:${slug}`, slug), RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX)) {
    return NextResponse.json({ error: "Too many saves — slow down." }, { status: 429 });
  }

  // A leaderboard reflects laps driven on a specific layout -- once the
  // owner changes the actual tiles, every recorded time (everyone else's,
  // not just the owner's own local best/ghost handled client-side in
  // engine-core.ts) was set on a route that no longer exists, so it's
  // cleared to let a new leaderboard form for the new layout. A rename/
  // description/tag-only save leaves cells untouched and doesn't trigger
  // this at all.
  const oldParsed = safeParseTrackDocument(existing.document);
  const layoutChanged =
    oldParsed.success && cellsChanged(oldParsed.data.track.cells, document.track.cells);

  const [updated] = await prisma.$transaction([
    prisma.track.update({
      where: { slug },
      data: {
        document,
        name: document.meta.name,
        description: document.meta.description,
        tags: document.meta.tags,
        difficulty: document.meta.difficulty,
      },
    }),
    // One row per save (PROJECT_PLAN.md §7) — empty of product features
    // until Milestone 3's version history UI, but capturing the trail from
    // day one avoids a backfill later.
    prisma.trackVersion.create({
      data: { trackId: existing.id, document },
    }),
    ...(layoutChanged ? [prisma.lapRecord.deleteMany({ where: { trackId: existing.id } })] : []),
  ]);

  // Trim anything past the newest MAX_VERSIONS_PER_TRACK. Two indexed
  // queries (there's no "delete by offset" in one), run after the save has
  // already committed so trimming can never delay or fail the save itself.
  const stale = await prisma.trackVersion.findMany({
    where: { trackId: existing.id },
    orderBy: { createdAt: "desc" },
    skip: MAX_VERSIONS_PER_TRACK,
    select: { id: true },
  });
  if (stale.length > 0) {
    await prisma.trackVersion.deleteMany({ where: { id: { in: stale.map((v) => v.id) } } });
  }

  return NextResponse.json({ ok: true, updatedAt: updated.updatedAt });
}

// No owner-facing DELETE here -- deleting a track outright is a moderation
// power reserved for the admin dashboard (/api/admin/tracks/[slug]), not
// something a player gets to do even to their own track. Players keep
// build/save/publish/rename; anything destructive is admin-only.
