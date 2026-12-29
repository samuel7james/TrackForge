// No server-only imports here, so the rules can be unit tested directly.
export const MAX_USERNAME_LENGTH = 40; // same limit the anonymous racer names always had
export const MIN_PASSWORD_LENGTH = 8;
// Hashing cost grows with input size, so an unbounded password would be a
// cheap way to burn server CPU.
export const MAX_PASSWORD_LENGTH = 128;

// Control characters, plus invisible/format characters (zero-width joiners,
// right-to-left overrides) that would let two names look identical.
const INVISIBLE_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

// Names that would read as the site itself speaking.
const RESERVED = new Set(["system", "admin", "administrator", "trackforge", "moderator"]);

/** The form uniqueness and login are decided on. */
export function usernameKey(username: string): string {
  return username.normalize("NFKC").trim().toLowerCase();
}

export function validateUsername(raw: unknown): { username: string } | { error: string } {
  const username = typeof raw === "string" ? raw.trim() : "";
  if (!username || username.length > MAX_USERNAME_LENGTH || !usernameKey(username)) {
    return { error: `Username must be 1-${MAX_USERNAME_LENGTH} characters` };
  }
  if (INVISIBLE_CHARS.test(username)) return { error: "Username contains invalid characters" };
  if (RESERVED.has(usernameKey(username))) return { error: "That username is reserved" };
  return { username };
}

export function validatePassword(raw: unknown): { password: string } | { error: string } {
  if (typeof raw !== "string" || raw.length < MIN_PASSWORD_LENGTH) {
    return { error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` };
  }
  if (raw.length > MAX_PASSWORD_LENGTH) {
    return { error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters` };
  }
  return { password: raw };
}
