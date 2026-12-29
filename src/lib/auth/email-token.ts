import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { emailLinkOrigin, sendEmail } from "@/lib/send-email";

const HOUR_MS = 60 * 60 * 1000;
// Counted in the database, so unlike rate-limit.ts it holds across server
// instances. Stops these forms being used to flood someone's inbox.
const MAX_PER_HOUR = 5;

const KINDS = {
  confirm: {
    path: "/confirm-email",
    lifetimeMs: 24 * HOUR_MS,
    subject: "Confirm your email for TrackForge",
    text: (username: string, link: string) =>
      `Confirm this email for the TrackForge account "${username}", so you can reset its password if you forget it:\n\n${link}\n\nThe link works for 24 hours. If this isn't your account, ignore this email.`,
  },
  reset: {
    path: "/reset-password",
    lifetimeMs: HOUR_MS,
    subject: "Reset your TrackForge password",
    text: (username: string, link: string) =>
      `Choose a new password for your TrackForge account "${username}":\n\n${link}\n\nThe link works once, for 1 hour. If you didn't ask for this, ignore this email and your password stays the same.`,
  },
} as const;

export type EmailTokenPurpose = keyof typeof KINDS;

export function hashEmailToken(token: unknown): string {
  return createHash("sha256").update(typeof token === "string" ? token : "").digest("hex");
}

/** Emails a single-use link. False when this account has had too many. */
export async function sendEmailLink(
  user: { id: string; username: string },
  purpose: EmailTokenPurpose,
  email: string
): Promise<boolean> {
  const now = Date.now();
  const kind = KINDS[purpose];
  const token = randomBytes(32).toString("hex");
  const allowed = await prisma.$transaction(async (tx) => {
    // Locks the account's row, so requests arriving together count one at a
    // time instead of all reading the same total and all passing.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
    const recent = await tx.emailToken.count({
      where: { userId: user.id, createdAt: { gt: new Date(now - HOUR_MS) } },
    });
    if (recent >= MAX_PER_HOUR) return false;
    await tx.emailToken.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date(now) } } });
    await tx.emailToken.create({
      data: {
        userId: user.id,
        purpose,
        email,
        tokenHash: hashEmailToken(token),
        expiresAt: new Date(now + kind.lifetimeMs),
      },
    });
    return true;
  });
  if (!allowed) return false;

  // After "#", so the token never reaches server logs or a Referer header.
  await sendEmail(email, kind.subject, kind.text(user.username, `${emailLinkOrigin()}${kind.path}#${token}`));
  return true;
}

export function findEmailToken(token: unknown, purpose: EmailTokenPurpose) {
  return prisma.emailToken.findFirst({
    where: { tokenHash: hashEmailToken(token), purpose, expiresAt: { gt: new Date() } },
    select: { id: true, userId: true, email: true },
  });
}
