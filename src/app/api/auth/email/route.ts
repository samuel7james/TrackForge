import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateEmail } from "@/lib/auth/email";
import { sendEmailLink } from "@/lib/auth/email-token";
import { verifyPassword } from "@/lib/auth/password";
import { getCurrentUser } from "@/lib/auth/session";
import { MAX_PASSWORD_LENGTH } from "@/lib/auth/username";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";
import { isEmailConfigured } from "@/lib/send-email";

// Asks to use an address for password resets. Nothing changes on the account
// until the link sent there is opened (email/confirm), so a mistyped address
// never gives a stranger a way in.
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!checkRateLimit(`email:${user.id}`, 15 * 60 * 1000, 10)) {
    return NextResponse.json({ error: "Too many attempts — try again later." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const result = validateEmail(body?.email);
  if ("error" in result) return NextResponse.json(result, { status: 400 });

  // The password again, because this address can take over the account: a
  // borrowed or stolen session alone must not be enough to change it.
  const password = typeof body?.password === "string" ? body.password.slice(0, MAX_PASSWORD_LENGTH + 1) : "";
  const account = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!(await verifyPassword(account?.passwordHash ?? null, password))) {
    return NextResponse.json({ error: "Wrong password" }, { status: 403 });
  }
  if (!isEmailConfigured()) {
    return NextResponse.json({ error: "Email isn't available right now" }, { status: 503 });
  }
  if (!(await sendEmailLink(user, "confirm", result.email))) {
    return NextResponse.json({ error: "Too many emails sent — try again in an hour." }, { status: 429 });
  }
  return NextResponse.json({ ok: true });
}
