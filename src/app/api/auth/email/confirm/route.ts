import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { findEmailToken } from "@/lib/auth/email-token";
import { rateLimitKey } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";

// A POST behind a button, not a GET: mail scanners open every link they see,
// and would confirm addresses nobody meant to. No session needed, since the
// email is often opened on another device.
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!checkRateLimit(rateLimitKey(request, "email-confirm", "shared"), 60 * 60 * 1000, 30)) {
    return NextResponse.json({ error: "Too many attempts — try again later." }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  const token = await findEmailToken(body?.token, "confirm");
  if (!token) return NextResponse.json({ error: "This link has expired or was already used" }, { status: 400 });

  try {
    await prisma.$transaction([
      prisma.user.update({ where: { id: token.userId }, data: { email: token.email } }),
      // All of them: a reset link sent to the previous address must die too.
      prisma.emailToken.deleteMany({ where: { userId: token.userId } }),
    ]);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Another account already uses this email" }, { status: 409 });
    }
    throw error;
  }
  return NextResponse.json({ ok: true });
}
