import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE = "trackforge-session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

// Plain SHA-256 is right here, unlike for passwords: the token is 256 random
// bits, so there is nothing to guess and nothing for a slow hash to protect.
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// Route Handlers only -- Server Components can't set cookies.
export async function startSession(userId: string): Promise<void> {
  const store = await cookies();
  // Logging in over an existing session replaces it, rather than leaving
  // the old one valid in the database with no cookie pointing at it.
  const previous = store.get(SESSION_COOKIE)?.value;
  const token = randomBytes(32).toString("hex");
  await prisma.$transaction([
    prisma.session.deleteMany({
      where: {
        OR: [
          { userId, expiresAt: { lt: new Date() } },
          ...(previous ? [{ tokenHash: hashToken(previous) }] : []),
        ],
      },
    }),
    prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
      },
    }),
  ]);
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  store.delete(SESSION_COOKIE);
}

export interface CurrentUser {
  id: string;
  username: string;
}

// Checked in Route Handlers and Server Components, never in proxy.ts: a
// session needs a database lookup on every check to be revocable.
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { expiresAt: true, user: { select: { id: true, username: true } } },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  return session.user;
}
