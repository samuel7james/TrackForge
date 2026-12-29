import { getSiteUrl } from "@/lib/site-url";

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

// Plain fetch to Resend's one endpoint, rather than another dependency.
// Plain text only: usernames appear in these messages, and text needs no
// escaping. Never throws, and never logs the recipient or the message,
// which contains a live link.
export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  try {
    const res = await fetch(`${process.env.RESEND_BASE_URL ?? "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`Email not sent: provider answered ${res.status}`);
  } catch (error) {
    console.error("Email not sent:", error instanceof Error ? error.name : "unknown error");
  }
}

// From configuration, never from the request's Host header: a forged Host
// would otherwise put an attacker's domain in a password reset email.
// Previews link to themselves, since their accounts exist only there.
export function emailLinkOrigin(): string {
  const preview = process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL;
  if (process.env.VERCEL_ENV === "preview" && preview) return `https://${preview}`;
  return getSiteUrl().replace(/\/+$/, "");
}
