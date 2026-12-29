import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/rate-limit";
import { rateLimitKey } from "@/lib/client-ip";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

const MAX_BODY_LENGTH = 500;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5; // 5 comments per account per 10 minutes
// Second budget keyed on the network address, since accounts are free to
// make. Higher than the per-account cap so a shared NAT of real commenters
// isn't unduly squeezed.
const IP_RATE_LIMIT_MAX = 20;
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// Signed with the account's username, never a client-submitted name.
export async function POST(request: Request, { params }: RouteContext) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to comment", code: "NEEDS_ACCOUNT" }, { status: 401 });
  }
  if (
    !checkRateLimit(`comment:${user.id}`, RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX) ||
    !checkRateLimit(rateLimitKey(request, "comment-ip", user.id), RATE_LIMIT_WINDOW_MS, IP_RATE_LIMIT_MAX)
  ) {
    return NextResponse.json(
      { error: "Too many comments — try again in a few minutes." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const text = typeof body?.body === "string" ? body.body.trim() : "";

  if (!text || text.length > MAX_BODY_LENGTH) {
    return NextResponse.json({ error: "Comment must be 1-500 characters" }, { status: 400 });
  }
  if (CONTROL_CHARS.test(text)) {
    return NextResponse.json({ error: "Comment contains invalid characters" }, { status: 400 });
  }

  const track = await prisma.track.findUnique({ where: { slug }, select: { id: true } });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const comment = await prisma.comment.create({
    data: { trackId: track.id, userId: user.id, displayName: user.username, body: text },
  });

  return NextResponse.json({
    id: comment.id,
    displayName: comment.displayName,
    body: comment.body,
    createdAt: comment.createdAt,
  });
}
