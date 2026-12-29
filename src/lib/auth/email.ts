// No server-only imports here, so the rules can be unit tested directly.
export const MAX_EMAIL_LENGTH = 254;

// Deliberately loose: the confirmation link is the real check. This only
// catches typos and anything that could be read as more than one recipient.
const EMAIL = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;

/** Lowercased, so one inbox can't back two accounts by changing case. */
export function validateEmail(raw: unknown): { email: string } | { error: string } {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL.test(email) || /\p{C}/u.test(email)) {
    return { error: "Enter a valid email address" };
  }
  return { email };
}
