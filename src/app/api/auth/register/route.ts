import { after, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { VIEWER_ID_COOKIE } from "@/lib/anonymous-id";
import { validateEmail } from "@/lib/auth/email";
import { sendEmailLink } from "@/lib/auth/email-token";
import { hashPassword } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { usernameKey, validatePassword, validateUsername } from "@/lib/auth/username";
import { rateLimitKey } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";
import { isEmailConfigured } from "@/lib/send-email";

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
// Faking a second identity used to mean clearing cookies; now it's a form
// submit, so this is tighter than the other limits. Still room for a
// household or classroom behind one address, and for a few taken names.
const RATE_LIMIT_MAX = 20;

const TAKEN = { error: "That name is already taken" };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!checkRateLimit(rateLimitKey(request, "register", "shared"), RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX)) {
    return NextResponse.json({ error: "Too many attempts — try again later." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const name = validateUsername(body?.username);
  if ("error" in name) return NextResponse.json(name, { status: 400 });
  const pass = validatePassword(body?.password);
  if ("error" in pass) return NextResponse.json(pass, { status: 400 });
  const { username } = name;
  // Optional. Not saved on the account until its owner opens the link.
  const recovery = body?.email ? validateEmail(body.email) : null;
  if (recovery && "error" in recovery) return NextResponse.json(recovery, { status: 400 });

  // Racer names claimed before accounts existed stay reserved for the
  // browser that claimed them; its viewer cookie is the proof. Compared
  // case-insensitively so "samuel" can't be registered over "Samuel". Raw
  // SQL because Prisma's insensitive mode is ILIKE, where a `%` or `_` in a
  // name acts as a wildcard.
  const viewerId = (await cookies()).get(VIEWER_ID_COOKIE)?.value ?? "";
  const holders = await prisma.$queryRaw<{ viewerId: string }[]>`
    SELECT "viewerId" FROM "DisplayName" WHERE lower("name") = lower(${username})`;
  if (holders.length > 0 && !holders.some((h) => h.viewerId === viewerId)) {
    return NextResponse.json(TAKEN, { status: 409 });
  }

  let userId: string;
  try {
    const user = await prisma.user.create({
      data: {
        username,
        usernameKey: usernameKey(username),
        passwordHash: await hashPassword(pass.password),
      },
      select: { id: true },
    });
    userId = user.id;
  } catch (error) {
    // The unique constraint, not a prior lookup, is what settles two people
    // registering the same name at once.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(TAKEN, { status: 409 });
    }
    throw error;
  }

  await startSession(userId);
  const emailPending = recovery !== null && isEmailConfigured();
  if (emailPending) after(() => sendEmailLink({ id: userId, username }, "confirm", recovery.email));
  return NextResponse.json({ username, emailPending });
}
