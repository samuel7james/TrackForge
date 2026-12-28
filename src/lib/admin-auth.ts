import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { timingSafeStringEqual } from "./timing-safe-compare";

// A single hardcoded operator identity (env vars only, never a database
// row) -- deliberately separate from the anonymous no-accounts model the
// rest of the app uses (viewerId/authorId cookies, editToken per track).
// Credentials are the user's own choice, set via ADMIN_USERNAME/
// ADMIN_PASSWORD; never hardcoded here.
export const ADMIN_SESSION_COOKIE = "trackforge-admin-session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 1 week

// The placeholder values .env.example ships with. If the deployment never
// changed them, there is effectively no admin password and the signing key
// is public knowledge (it's in the repo) -- so anyone could forge a session
// cookie. Refuse to treat these as valid rather than fail open. A real
// secret must also be long enough to be worth signing with.
const PLACEHOLDER_CREDENTIAL = "change-me";
const PLACEHOLDER_SECRET = "change-me-to-a-long-random-string";
const MIN_SECRET_LENGTH = 32;

function isUsableSecret(secret: string | undefined): secret is string {
  return Boolean(secret) && secret !== PLACEHOLDER_SECRET && secret!.length >= MIN_SECRET_LENGTH;
}

export function verifyAdminCredentials(username: string, password: string): boolean {
  const expectedUsername = process.env.ADMIN_USERNAME ?? "";
  const expectedPassword = process.env.ADMIN_PASSWORD ?? "";
  if (!expectedUsername || !expectedPassword) return false;
  // Never accept the shipped placeholders, even if a request literally sends
  // "change-me"/"change-me" -- an unconfigured deployment has no real admin.
  if (expectedUsername === PLACEHOLDER_CREDENTIAL || expectedPassword === PLACEHOLDER_CREDENTIAL) {
    return false;
  }
  return (
    timingSafeStringEqual(username, expectedUsername) &&
    timingSafeStringEqual(password, expectedPassword)
  );
}

// Global revocation lever. Stateless cookies can't be individually revoked
// (logout only clears the cookie in the caller's own browser; a copied or
// stolen one keeps working until it expires). Folding an operator-settable
// epoch into the signature means bumping ADMIN_SESSION_EPOCH -- or rotating
// ADMIN_SESSION_SECRET -- instantly invalidates every outstanding session.
function currentEpoch(): string {
  return process.env.ADMIN_SESSION_EPOCH ?? "1";
}

function sign(value: string): string {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!isUsableSecret(secret)) {
    throw new Error("ADMIN_SESSION_SECRET is not set to a usable value");
  }
  // The epoch is mixed into the signed material, not the cookie's readable
  // payload, so the cookie shape (`<expiry>.<hmac>`) is unchanged.
  return createHmac("sha256", secret).update(`${value}.${currentEpoch()}`).digest("hex");
}

// Not a JWT -- a session cookie value is just `<expiryTimestamp>.<hmac>`.
// One hardcoded admin identity needs no claims/subject, just "is this
// request holding a signature only the server's own secret could have
// produced (under the current epoch), and has it not expired yet."
export function createAdminSessionToken(): { token: string; maxAge: number } {
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  const payload = String(expiresAt);
  return { token: `${payload}.${sign(payload)}`, maxAge: SESSION_MAX_AGE_SECONDS };
}

export function verifyAdminSessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const separatorIndex = token.indexOf(".");
  if (separatorIndex === -1) return false;
  const payload = token.slice(0, separatorIndex);
  const signature = token.slice(separatorIndex + 1);
  if (!payload || !signature) return false;
  try {
    // Fail closed (treat as "not authenticated"), not an unhandled crash --
    // sign() throws if ADMIN_SESSION_SECRET isn't set in this environment,
    // and a misconfigured secret should redirect to login, not 500 the
    // whole page. This is the one path a real cookie can reach `sign()`
    // from, so it's the one place this needs guarding.
    if (!timingSafeStringEqual(signature, sign(payload))) return false;
  } catch {
    return false;
  }
  const expiresAt = Number(payload);
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

// Route Handlers aren't covered by the (dashboard) layout's redirect --
// that only guards page rendering -- so every /api/admin/* action route
// calls this itself before doing anything.
export async function isAdminSessionValid(): Promise<boolean> {
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  return verifyAdminSessionToken(token);
}
