import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findEmailToken } from "@/lib/auth/email-token";
import { hashPassword } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { validatePassword } from "@/lib/auth/username";
import { rateLimitKey } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";

const EXPIRED = { error: "This link has expired or was already used. Ask for a new one." };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!checkRateLimit(rateLimitKey(request, "reset-password", "shared"), 60 * 60 * 1000, 20)) {
    return NextResponse.json({ error: "Too many attempts — try again later." }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  const pass = validatePassword(body?.password);
  if ("error" in pass) return NextResponse.json(pass, { status: 400 });
  const token = await findEmailToken(body?.token, "reset");
  if (!token) return NextResponse.json(EXPIRED, { status: 400 });

  const passwordHash = await hashPassword(pass.password);
  const changed = await prisma.$transaction(async (tx) => {
    // The delete decides who used the link, so two requests can't both.
    const { count } = await tx.emailToken.deleteMany({ where: { id: token.id } });
    if (count === 0) return false;
    await tx.emailToken.deleteMany({ where: { userId: token.userId } });
    await tx.user.update({ where: { id: token.userId }, data: { passwordHash } });
    // Signs out everywhere: whoever prompted the reset may still be signed in.
    await tx.session.deleteMany({ where: { userId: token.userId } });
    return true;
  });
  if (!changed) return NextResponse.json(EXPIRED, { status: 400 });

  await startSession(token.userId);
  return NextResponse.json({ ok: true });
}
