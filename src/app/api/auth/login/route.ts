import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { MAX_PASSWORD_LENGTH, MAX_USERNAME_LENGTH, usernameKey } from "@/lib/auth/username";
import { rateLimitKey } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const PER_ORIGIN_MAX = 20;
// Bounds a distributed guess at one account. Much looser than the
// per-origin budget, because usernames are public: a tight limit here would
// let anyone lock a player out just by failing logins under their name.
const PER_ACCOUNT_MAX = 100;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const key = usernameKey(username.slice(0, MAX_USERNAME_LENGTH));
  const accountBucket = createHash("sha256").update(key).digest("hex");

  if (
    !checkRateLimit(rateLimitKey(request, "login", "shared"), RATE_LIMIT_WINDOW_MS, PER_ORIGIN_MAX) ||
    !checkRateLimit(`login-account:${accountBucket}`, RATE_LIMIT_WINDOW_MS, PER_ACCOUNT_MAX)
  ) {
    return NextResponse.json({ error: "Too many attempts — try again later." }, { status: 429 });
  }

  // One message for every failure, so it never confirms a username exists.
  const invalid = () =>
    NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
  // NUL is the one character Postgres rejects outright with an error.
  if (!key || key.includes("\0") || username.length > MAX_USERNAME_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return invalid();
  }

  const user = await prisma.user.findUnique({
    where: { usernameKey: key },
    select: { id: true, username: true, passwordHash: true },
  });
  if (!(await verifyPassword(user?.passwordHash ?? null, password)) || !user) return invalid();

  await startSession(user.id);
  return NextResponse.json({ username: user.username });
}
