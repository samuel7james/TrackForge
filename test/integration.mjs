// Integration regression tests for the security-hardening pass.
//
// These need a running server and a database, so they are NOT part of `npm
// test` (the unit suite). Run against a local production build:
//
//   docker compose up -d
//   DATABASE_URL=... DATABASE_URL_UNPOOLED=... ADMIN_USERNAME=audit ADMIN_PASSWORD=audit-local-pw \
//     ADMIN_SESSION_SECRET=<32+ chars> npx next build && npx next start -p 3100
//   BASE_URL=http://localhost:3100 node test/integration.mjs
//
// Exit code is non-zero if any check fails. Each check maps to a finding ID
// from the Phase 1 audit and asserts the fixed behaviour (and, where noted,
// the behaviour that was broken before the fix).
import { randomUUID } from "node:crypto";

const B = process.env.BASE_URL ?? "http://localhost:3100";
const J = { "content-type": "application/json" };
const V = "trackforge-viewer-id";
const ip = () => "10." + Array.from({ length: 3 }, () => Math.floor(Math.random() * 254) + 1).join(".");

let failures = 0;
function check(id, desc, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${desc}`);
  if (!ok) failures++;
}

async function req(method, path, { h = {}, b } = {}) {
  const res = await fetch(B + path, {
    method,
    redirect: "manual",
    headers: { ...(b !== undefined ? J : {}), ...h },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json, headers: res.headers };
}

function doc(name, over = {}) {
  return {
    formatVersion: 2,
    meta: { id: randomUUID(), slug: "", name, description: "", authorId: "", tags: [],
      difficulty: "beginner", estimatedLapTimeMs: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    environment: { weather: "sunny", timeOfDay: 12, fogDensity: 0.02 },
    track: { cells: over.cells ?? [[0, 0, "track-finish", 0], [0, 1, "track-straight", 0]] },
    objects: [], validation: { isValid: false, issues: [], validatedAt: null },
  };
}
const mkTrack = async (name, over) =>
  (await req("POST", "/api/tracks", { h: { "x-real-ip": ip() }, b: { document: doc(name, over) } })).json;

const T = Date.now().toString(36);

// F1 — admin dashboard data must not reach an unauthenticated caller, via
// either the redirect body or the RSC payload.
{
  const victim = randomUUID();
  const name = "victim-" + T;
  await req("POST", "/api/display-names/claim", { h: { cookie: `${V}=${victim}`, "x-real-ip": ip() }, b: { name } });
  const plain = await req("GET", "/admin");
  const rsc = await req("GET", "/admin", { h: { RSC: "1" } });
  const leaks = (r) => r.text.includes(name) || r.text.includes(victim);
  check("F1", "anon GET /admin redirects and leaks no dashboard data", plain.status === 307 && !leaks(plain));
  check("F1", "anon GET /admin with RSC header leaks no dashboard data", !leaks(rsc));
}

// F5 — a stranger who knows the slug must not be able to burn the save
// budget and lock the owner out. Unauthenticated PATCHes are rejected before
// the limiter, so the owner's own save still succeeds afterwards.
{
  const t = await mkTrack("lock-" + T);
  for (let i = 0; i < 160; i++) await req("PATCH", `/api/tracks/${t.slug}`, { h: { "x-real-ip": ip() }, b: {} });
  const owner = await req("PATCH", `/api/tracks/${t.slug}`, {
    h: { "x-edit-token": t.editToken, "x-real-ip": ip() }, b: { document: doc("lock-" + T) },
  });
  check("F5", "owner can still save after 160 unauth PATCH attempts", owner.status === 200);
}

// F6 — dropping the cookie must not grant unlimited name claims / comments
// from one network address.
{
  const results = [];
  for (let i = 0; i < 40; i++) {
    results.push((await req("POST", "/api/display-names/claim",
      { h: { "x-real-ip": "10.77.77.77" }, b: { name: `squat-${T}-${i}` } })).status);
  }
  check("F6", "one IP, no cookie: name claims are throttled (some 429)", results.includes(429));
}

// F11 — publish compares the token in constant time and is rate limited.
{
  const t = await mkTrack("pub-" + T);
  const statuses = [];
  for (let i = 0; i < 40; i++) {
    statuses.push((await req("POST", `/api/tracks/${t.slug}/publish`,
      { h: { "x-edit-token": "a".repeat(64), "x-real-ip": "10.88.88.88" } })).status);
  }
  check("F11", "publish with wrong token is rate limited (some 429)", statuses.includes(429));
  const good = await req("POST", `/api/tracks/${t.slug}/publish`, { h: { "x-edit-token": t.editToken, "x-real-ip": ip() } });
  check("F11", "publish with correct token still works", good.status === 200 && good.json.isPublished === true);
}

// F13 — concurrent toggles/submissions never return a 500.
{
  const t = await mkTrack("race-" + T);
  const v = randomUUID();
  const likes = await Promise.all(Array.from({ length: 12 }, () =>
    req("POST", `/api/tracks/${t.slug}/like`, { h: { cookie: `${V}=${v}` } })));
  check("F13", "12 concurrent likes: no 500", likes.every((r) => r.status === 200));

  await req("POST", `/api/tracks/${t.slug}/publish`, { h: { "x-edit-token": t.editToken, "x-real-ip": ip() } });
  await req("POST", "/api/display-names/claim", { h: { cookie: `${V}=${v}`, "x-real-ip": ip() }, b: { name: "racer-" + T } });
  const tok = (await req("POST", `/api/tracks/${t.slug}/session`, { h: { cookie: `${V}=${v}`, "x-real-ip": ip() } })).json.token;
  const laps = await Promise.all([900, 800, 700, 600, 500].map((timeMs) =>
    req("POST", `/api/tracks/${t.slug}/laptimes`, { h: { cookie: `${V}=${v}`, origin: B }, b: { timeMs, sessionToken: tok } })));
  check("F13", "5 concurrent first-lap submissions: no 500", laps.every((r) => r.status !== 500));
}

// F14 — control characters are rejected / stripped, never a 500.
{
  const n = await req("POST", "/api/display-names/claim", { h: { "x-real-ip": ip() }, b: { name: "a\u0000b" } });
  check("F14", "NUL byte in display name is a 400, not a 500", n.status === 400);
  const q = await req("GET", "/discover?q=%00");
  check("F14", "NUL byte in discover query does not 500", q.status === 200);
}

// F3 — a track with an extreme coordinate is rejected at create, not stored.
{
  const bad = await req("POST", "/api/tracks", { h: { "x-real-ip": ip() },
    b: { document: doc("coord-" + T, { cells: [[0, 0, "track-finish", 0], [9e15, 9e15, "track-straight", 0]] }) } });
  check("F3", "extreme-coordinate track is rejected at create (400)", bad.status === 400);
}

// F15 — the stored document's meta.slug is pinned to the row's real slug.
{
  const target = await mkTrack("target-" + T);
  const m = await mkTrack("mal-" + T);
  await req("PATCH", `/api/tracks/${m.slug}`, { h: { "x-edit-token": m.editToken, "x-real-ip": ip() },
    b: { document: doc("mal-" + T, {}) } });
  // try to point its meta.slug at another track
  const d = doc("mal-" + T);
  d.meta.slug = target.slug;
  await req("PATCH", `/api/tracks/${m.slug}`, { h: { "x-edit-token": m.editToken, "x-real-ip": ip() }, b: { document: d } });
  const got = await req("GET", `/api/tracks/${m.slug}`);
  check("F15", "stored meta.slug is forced to the row's own slug", got.json.document.meta.slug === m.slug);
}

console.log(`\n${failures === 0 ? "ALL PASS" : failures + " FAILED"}`);
process.exit(failures === 0 ? 0 : 1);
