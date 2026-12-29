import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateEmail } from "@/lib/auth/email";
import { sendEmailLink } from "@/lib/auth/email-token";
import { rateLimitKey } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";
import { isEmailConfigured } from "@/lib/send-email";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!checkRateLimit(rateLimitKey(request, "forgot-password", "shared"), 60 * 60 * 1000, 10)) {
    return NextResponse.json({ error: "Too many attempts — try again later." }, { status: 429 });
  }
  if (!isEmailConfigured()) {
    return NextResponse.json({ error: "Password reset isn't available right now" }, { status: 503 });
  }
  const body = await request.json().catch(() => null);
  const result = validateEmail(body?.email);
  if ("error" in result) return NextResponse.json(result, { status: 400 });

  // Looked up only after responding, so neither the answer nor how long it
  // takes reveals whether an address has an account.
  after(async () => {
    const user = await prisma.user.findUnique({
      where: { email: result.email },
      select: { id: true, username: true },
    });
    if (user) await sendEmailLink(user, "reset", result.email);
  });
  return NextResponse.json({ ok: true });
}
