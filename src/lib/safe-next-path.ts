// Where to send someone after signing in. `next` comes from the URL, so it
// must never lead off this site -- "//evil.com", "/\evil.com" and
// "/.//evil.com" all start with a slash and all would.
export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/")) return null;
  try {
    const url = new URL(raw, "http://internal.invalid");
    if (url.origin !== "http://internal.invalid" || url.pathname.startsWith("//")) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}
