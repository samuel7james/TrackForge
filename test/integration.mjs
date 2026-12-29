// Integration regression tests for the security-hardening pass.
//
// These need a running server and a database, so they are NOT part of `npm
// test` (the unit suite). Run against a local production build:
//
//   docker compose up -d
//   DATABASE_URL=... DATABASE_URL_UNPOOLED=... ADMIN_USERNAME=audit ADMIN_PASSWORD=audit-local-pw \
//     ADMIN_SESSION_SECRET=<32+ chars> RESEND_API_KEY=x EMAIL_FROM=a@example.com \
//     RESEND_BASE_URL=http://localhost:3199 npx next build && npx next start -p 3100
//   DATABASE_URL=... BASE_URL=http://localhost:3100 node test/integration.mjs
//
// Exit code is non-zero if any check fails. Each check maps to a finding ID
// from the Phase 1 audit and asserts the fixed behaviour (and, where noted,
// the behaviour that was broken before the fix).
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { PrismaClient } from "@prisma/client";

// Rows from before accounts can't be created over HTTP any more, so those
// are seeded directly. Local databases only -- this must never touch a real one.
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL ?? "http://unset").hostname)) {
  console.error("Set DATABASE_URL to the local test database the server is using.");
  process.exit(1);
}
const db = new PrismaClient();

const B = process.env.BASE_URL ?? "http://localhost:3100";
const J = { "content-type": "application/json" };
const V = "trackforge-viewer-id";
const ip = () => "10." + Array.from({ length: 3 }, () => Math.floor(Math.random() * 254) + 1).join(".");

// Random per run, so a rerun inside the limiter's window starts fresh.
const oneAddress = ip();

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
const S = "trackforge-session";
const password = "integration-test-pw";
const post = (path, b, cookie = "", h = {}) =>
  req("POST", path, { h: { origin: B, "x-real-ip": ip(), cookie, ...h }, b });
const sessionOf = (r) => r.headers.getSetCookie().find((c) => c.startsWith(S + "="))?.split(";")[0] ?? "";
/** Registers a fresh account and returns its session cookie. */
const signUp = async (username, cookie = "") => sessionOf(await post("/api/auth/register", { username, password }, cookie));
const mkTrack = async (name, cookie, over) => (await post("/api/tracks", { document: doc(name, over) }, cookie)).json;

const T = Date.now().toString(36);
const builder = await signUp("builder-" + T);

// F1 — admin dashboard data must not reach an unauthenticated caller, via
// either the redirect body or the RSC payload.
{
  const victim = randomUUID();
  const name = "victim-" + T;
  await db.displayName.create({ data: { name, viewerId: victim } });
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
  const t = await mkTrack("lock-" + T, builder);
  for (let i = 0; i < 160; i++) await req("PATCH", `/api/tracks/${t.slug}`, { h: { "x-real-ip": ip() }, b: {} });
  const owner = await req("PATCH", `/api/tracks/${t.slug}`, {
    h: { cookie: builder, "x-real-ip": ip() }, b: { document: doc("lock-" + T) },
  });
  check("F5", "owner can still save after 160 unauth PATCH attempts", owner.status === 200);
}

// F11 — publish refuses non-owners and is rate limited.
{
  const t = await mkTrack("pub-" + T, builder);
  const other = await signUp("other-" + T);
  const statuses = [];
  for (let i = 0; i < 40; i++) {
    statuses.push((await req("POST", `/api/tracks/${t.slug}/publish`,
      { h: { cookie: other, "x-real-ip": oneAddress } })).status);
  }
  check("F11", "publish by a non-owner is refused, then rate limited", statuses[0] === 403 && statuses.includes(429) && !statuses.includes(200));
  const good = await post(`/api/tracks/${t.slug}/publish`, undefined, builder);
  check("F11", "the owner can publish", good.status === 200 && good.json.isPublished === true);
}

// F13 — concurrent toggles/submissions never return a 500.
{
  const t = await mkTrack("race-" + T, builder);
  const racer = await signUp("racer-" + T);
  const likes = await Promise.all(Array.from({ length: 12 }, () => post(`/api/tracks/${t.slug}/like`, undefined, racer)));
  check("F13", "12 concurrent likes: no 500", likes.every((r) => r.status === 200));

  const tok = (await post(`/api/tracks/${t.slug}/session`, undefined, racer)).json.token;
  const laps = await Promise.all([900, 800, 700, 600, 500].map((timeMs) =>
    post(`/api/tracks/${t.slug}/laptimes`, { timeMs, sessionToken: tok }, racer)));
  check("F13", "5 concurrent first-lap submissions: no 500", laps.every((r) => r.status !== 500));
}

// F14 — control characters are rejected / stripped, never a 500.
{
  const n = await post("/api/auth/register", { username: "a\u0000b", password });
  check("F14", "NUL byte in username is a 400, not a 500", n.status === 400);
  const q = await req("GET", "/discover?q=%00");
  check("F14", "NUL byte in discover query does not 500", q.status === 200);
}

// F3 — a track with an extreme coordinate is rejected at create, not stored.
{
  const bad = await post("/api/tracks",
    { document: doc("coord-" + T, { cells: [[0, 0, "track-finish", 0], [9e15, 9e15, "track-straight", 0]] }) }, builder);
  check("F3", "extreme-coordinate track is rejected at create (400)", bad.status === 400);
}

// F15 — the stored document's meta.slug is pinned to the row's real slug.
{
  const target = await mkTrack("target-" + T, builder);
  const m = await mkTrack("mal-" + T, builder);
  await req("PATCH", `/api/tracks/${m.slug}`, { h: { cookie: builder, "x-real-ip": ip() },
    b: { document: doc("mal-" + T, {}) } });
  // try to point its meta.slug at another track
  const d = doc("mal-" + T);
  d.meta.slug = target.slug;
  await req("PATCH", `/api/tracks/${m.slug}`, { h: { cookie: builder, "x-real-ip": ip() }, b: { document: d } });
  const got = await req("GET", `/api/tracks/${m.slug}`);
  check("F15", "stored meta.slug is forced to the row's own slug", got.json.document.meta.slug === m.slug);
}

// Accounts (docs/ACCOUNTS.md).
const signedIn = async (c) => (await req("GET", "/account", { h: { cookie: c } })).status === 200;
/** A track as it existed before accounts: no owner, edited by token. */
const legacyTrack = (name) => db.track.create({
  data: { slug: `${name}-${T}`, name: `${name}-${T}`, authorId: randomUUID(), editToken: randomUUID() + randomUUID(),
    document: { ...doc(`${name}-${T}`), meta: { ...doc(`${name}-${T}`).meta, slug: `${name}-${T}` } } },
});
const count = () => Promise.all([db.like.count(), db.lapRecord.count(), db.comment.count(), db.track.count(), db.user.count(), db.displayName.count()]);

// Signing up and in.
{
  const v = randomUUID();
  const viewer = `${V}=${v}`;
  const name = "Acct-" + T;
  await db.displayName.create({ data: { name, viewerId: v } });
  check("AUTH", "register without an Origin is refused",
    (await req("POST", "/api/auth/register", { h: { "x-real-ip": ip() }, b: { username: "x" + T, password } })).status === 403);
  check("AUTH", "a stranger can't register an existing racer's name, in any case",
    (await post("/api/auth/register", { username: name.toUpperCase(), password })).status === 409);
  check("AUTH", "short password is a 400", (await post("/api/auth/register", { username: "s" + T, password: "short" })).status === 400);
  const reg = await post("/api/auth/register", { username: name, password }, viewer);
  const laptop = sessionOf(reg);
  check("AUTH", "the racer's own browser can register that name", reg.status === 200 && laptop !== "");
  check("AUTH", "session cookie is HttpOnly and SameSite",
    reg.headers.getSetCookie().some((c) => c.startsWith(S) && /; HttpOnly/i.test(c) && /; SameSite=lax/i.test(c)));
  const racing = await Promise.all([1, 2, 3, 4].map(() => post("/api/auth/register", { username: "dup-" + T, password })));
  check("AUTH", "concurrent registrations: exactly one wins, no 500",
    racing.filter((r) => r.status === 200).length === 1 && racing.every((r) => [200, 409].includes(r.status)));

  const phone = sessionOf(await post("/api/auth/login", { username: name.toLowerCase(), password }));
  check("AUTH", "login works on a second device", phone !== "" && (await signedIn(phone)));
  const wrong = await post("/api/auth/login", { username: name, password: "not-the-password" });
  const missing = await post("/api/auth/login", { username: "ghost-" + T, password });
  check("AUTH", "wrong password and unknown user look the same", wrong.status === 401 && missing.status === 401 && wrong.text === missing.text);
  check("AUTH", "NUL byte in login is a 401, not a 500", (await post("/api/auth/login", { username: "a\u0000b", password })).status === 401);
  await post("/api/auth/logout", undefined, phone);
  check("AUTH", "logout revokes that session on the server", !(await signedIn(phone)));
  check("AUTH", "logout leaves the other device signed in", await signedIn(laptop));
  const guesses = [];
  for (let i = 0; i < 25; i++) guesses.push((await post("/api/auth/login", { username: name, password: "guess" + i }, "", { "x-real-ip": oneAddress })).status);
  check("AUTH", "login guessing from one address is throttled", guesses.includes(429));
  check("AUTH", "that doesn't lock the owner out elsewhere", (await post("/api/auth/login", { username: name, password })).status === 200);
}

// Guests can look and drive, and write nothing.
{
  const t = await mkTrack("guest-" + T, builder);
  await post(`/api/tracks/${t.slug}/publish`, undefined, builder);
  const before = await count();
  const guest = `${V}=${randomUUID()}`;
  const pages = await Promise.all([`/t/${t.slug}`, `/editor/${t.slug}?autoplay=1`, "/editor/new", "/challenge", "/discover", `/api/tracks/${t.slug}/leaderboard`]
    .map((path) => req("GET", path, { h: { cookie: guest } })));
  check("GUEST", "every driving page opens without signing in", pages.every((r) => r.status === 200));
  const race = await post(`/api/tracks/${t.slug}/session`, undefined, guest);
  check("GUEST", "opening a race works and keeps the local ghost", race.status === 200 && race.json.token === null && race.json.hasRecord === null);
  const writes = await Promise.all([
    post(`/api/tracks/${t.slug}/laptimes`, { timeMs: 9000, sessionToken: "x" }, guest),
    post(`/api/tracks/${t.slug}/like`, undefined, guest),
    post(`/api/tracks/${t.slug}/comments`, { body: "hi" }, guest),
    post("/api/tracks", { document: doc("nope-" + T) }, guest),
    post(`/api/tracks/${t.slug}/publish`, undefined, guest),
    req("PATCH", `/api/tracks/${t.slug}`, { h: { cookie: guest, "x-real-ip": ip() }, b: { document: doc("nope-" + T) } }),
  ]);
  check("GUEST", "every write is a 401 that asks for an account", writes.every((r) => r.status === 401 && r.json.code === "NEEDS_ACCOUNT"));
  // /challenge may have generated today's track, so tracks can grow by one.
  const after = await count();
  check("GUEST", "guests leave no rows behind", after.every((n, i) => (i === 3 ? n - before[i] <= 1 : n === before[i])));
}

// The point of all this: one player, two devices.
{
  const name = "Multi-" + T;
  const laptop = await signUp(name);
  const phone = sessionOf(await post("/api/auth/login", { username: name, password }));
  const t = await mkTrack("multi-" + T, laptop);
  const edited = await req("PATCH", `/api/tracks/${t.slug}`, { h: { cookie: phone, "x-real-ip": ip() }, b: { document: doc("multi-" + T) } });
  check("DEVICES", "a track saved on one device can be edited on the other", edited.status === 200);
  check("DEVICES", "its draft shows in My tracks on the other device",
    (await req("GET", "/my-tracks", { h: { cookie: phone } })).text.includes("multi-" + T));
  check("DEVICES", "and published from there", (await post(`/api/tracks/${t.slug}/publish`, undefined, phone)).status === 200);
  check("DEVICES", "another account can't edit it",
    (await req("PATCH", `/api/tracks/${t.slug}`, { h: { cookie: builder, "x-real-ip": ip() }, b: { document: doc("multi-" + T) } })).status === 403);

  const raceOn = async (cookie, timeMs) => {
    const token = (await post(`/api/tracks/${t.slug}/session`, undefined, cookie)).json.token;
    await new Promise((r) => setTimeout(r, Math.max(0, timeMs - 1000)));
    return post(`/api/tracks/${t.slug}/laptimes`, { timeMs, sessionToken: token }, cookie);
  };
  const [slow, fast] = [await raceOn(laptop, 3500), await raceOn(phone, 3000)];
  check("DEVICES", "laps from both devices are accepted", slow.status === 200 && fast.status === 200 && fast.json.isNewPersonalBest);
  const board = (await req("GET", `/api/tracks/${t.slug}/leaderboard`, { h: { cookie: laptop } })).json.entries;
  check("DEVICES", "they are one leaderboard entry, the best time, marked as you",
    board.length === 1 && board[0].timeMs === 3000 && board[0].displayName === name && board[0].isViewer);
  const stolen = (await post(`/api/tracks/${t.slug}/session`, undefined, laptop)).json.token;
  check("DEVICES", "a race token can't be spent by another account",
    (await post(`/api/tracks/${t.slug}/laptimes`, { timeMs: 1000, sessionToken: stolen }, builder)).status === 403);
  const c = await post(`/api/tracks/${t.slug}/comments`, { body: "hello", displayName: "Someone else" }, phone);
  check("DEVICES", "comments carry the account's name", c.status === 200 && c.json.displayName === name);
}

// Claiming what a browser made before accounts.
{
  const v = randomUUID();
  const viewer = `${V}=${v}`;
  const [mine, slower, faster, late] = await Promise.all(["mine", "slower", "faster", "late"].map(legacyTrack));
  const owner = await signUp("claimer-" + T);
  const thief = await signUp("thief-" + T);
  const user = await db.user.findUnique({ where: { username: "claimer-" + T } });
  const lap = (trackId, timeMs, extra) => ({ trackId, timeMs, displayName: "old-name", viewerId: v, ...extra });
  const account = { userId: user.id, viewerId: `account:${user.id}`, displayName: user.username };
  await db.lapRecord.createMany({ data: [
    lap(mine.id, 9000),
    lap(slower.id, 9000), lap(slower.id, 8000, account),
    lap(faster.id, 7000), lap(faster.id, 8000, account),
  ] });
  await db.like.createMany({ data: [
    { trackId: mine.id, viewerId: v },
    { trackId: slower.id, viewerId: v }, { trackId: slower.id, viewerId: account.viewerId, userId: user.id },
  ] });
  await db.track.update({ where: { id: slower.id }, data: { likeCount: 2 } });

  check("CLAIM", "claiming while signed out is a 401", (await post("/api/auth/claim-legacy", {}, viewer)).status === 401);
  // The track's authorId is public; holding it must prove nothing.
  const forged = await post("/api/auth/claim-legacy", { tracks: [{ slug: mine.slug, editToken: "a".repeat(64) }] },
    `${thief}; ${V}=${mine.authorId}; trackforge-author-id=${mine.authorId}`);
  check("CLAIM", "the public author id takes nothing", forged.status === 200 && Object.values(forged.json).every((n) => n === 0));
  check("CLAIM", "malformed claim body is not a 500",
    (await post("/api/auth/claim-legacy", { tracks: [null, 5, { slug: "a\u0000" }] }, thief)).status === 200);

  const patch = (cookie, track) => req("PATCH", `/api/tracks/${track.slug}`,
    { h: { cookie, "x-edit-token": track.editToken, "x-real-ip": ip() }, b: { document: doc(track.name) } });
  check("CLAIM", "an unclaimed track is still editable with its token once signed in", (await patch(owner, late)).status === 200);

  const body = { tracks: [mine, late].map(({ slug, editToken }) => ({ slug, editToken })) };
  const claim = await post("/api/auth/claim-legacy", body, `${owner}; ${viewer}`);
  check("CLAIM", "the real owner claims tracks, laps and likes",
    claim.status === 200 && claim.json.tracks === 2 && claim.json.laps === 3 && claim.json.likes === 2);
  const laps = await db.lapRecord.findMany({ where: { trackId: { in: [mine.id, slower.id, faster.id] } } });
  const time = (track) => laps.filter((l) => l.trackId === track.id).map((l) => l.timeMs).join();
  check("CLAIM", "duplicate laps merge and the faster one wins", time(mine) === "9000" && time(slower) === "8000" && time(faster) === "7000");
  check("CLAIM", "claimed laps show the account's name", laps.every((l) => l.userId === user.id && l.displayName === user.username));
  check("CLAIM", "a duplicate like is removed and uncounted",
    (await db.track.findUnique({ where: { id: slower.id } })).likeCount === 1 && (await db.like.count({ where: { trackId: slower.id } })) === 1);
  const again = await post("/api/auth/claim-legacy", body, `${thief}; ${viewer}`);
  check("CLAIM", "claimed rows can't move to another account", again.status === 200 && Object.values(again.json).every((n) => n === 0));
  check("CLAIM", "an old edit token stops working once the track is owned", (await patch(thief, late)).status === 403);
}

// Password reset. This plays the email provider and reads the links it's sent.
{
  const inbox = [];
  const provider = createServer((q, r) => {
    let raw = "";
    q.on("data", (d) => (raw += d)).on("end", () => { inbox.push(JSON.parse(raw)); r.end("{}"); });
  });
  await new Promise((r) => provider.listen(3199, r));
  const mail = async (n) => {
    for (let i = 0; i < 40 && inbox.length < n; i++) await new Promise((r) => setTimeout(r, 100));
    return inbox[n - 1];
  };
  const tokenIn = (m) => m?.text.match(/#([0-9a-f]{64})/)?.[1];
  const username = "forgot-" + T;
  const email = `forgot-${T}@example.com`;
  const reg = await post("/api/auth/register", { username, password, email: email.toUpperCase() });
  const laptop = sessionOf(reg);
  const first = await mail(1);
  const userRow = () => db.user.findUnique({ where: { username } });
  check("RESET", "signing up with an email sends a confirmation to it", reg.json.emailPending === true && first?.to[0] === email && Boolean(tokenIn(first)));
  check("RESET", "the address isn't attached until confirmed", (await userRow()).email === null);
  const early = await post("/api/auth/forgot-password", { email });
  await new Promise((r) => setTimeout(r, 500));
  check("RESET", "an unconfirmed address gets no reset link, and the answer doesn't say so", early.status === 200 && inbox.length === 1);
  check("RESET", "a confirm link can't reset a password", (await post("/api/auth/reset-password", { token: tokenIn(first), password: "another-password" })).status === 400);
  check("RESET", "confirming attaches it", (await post("/api/auth/email/confirm", { token: tokenIn(first) })).status === 200 && (await userRow()).email === email);
  check("RESET", "a confirm link works once", (await post("/api/auth/email/confirm", { token: tokenIn(first) })).status === 400);

  const forgot = await post("/api/auth/forgot-password", { email }, "", { "x-forwarded-host": "evil.example" });
  const sent = await mail(2);
  const token = tokenIn(sent);
  check("RESET", "a known address answers exactly like an unknown one", forgot.status === 200 && forgot.text === early.text);
  check("RESET", "the link points at the configured site, not a forged host", Boolean(token) && !sent.text.includes("evil.example"));
  check("RESET", "only a hash of the token is stored", (await db.emailToken.count({ where: { tokenHash: token } })) === 0);
  check("RESET", "a weak new password is refused and keeps the link", (await post("/api/auth/reset-password", { token, password: "short" })).status === 400);
  const fresh = "brand-new-password";
  const resets = await Promise.all([1, 2, 3].map(() => post("/api/auth/reset-password", { token, password: fresh })));
  const won = resets.filter((r) => r.status === 200);
  check("RESET", "a reset link works exactly once, even at the same moment", won.length === 1 && resets.every((r) => [200, 400].includes(r.status)));
  check("RESET", "it signs you in here and out everywhere else", (await signedIn(sessionOf(won[0]))) && !(await signedIn(laptop)));
  check("RESET", "the new password works and the old one doesn't",
    (await post("/api/auth/login", { username, password: fresh })).status === 200 && (await post("/api/auth/login", { username, password })).status === 401);

  await post("/api/auth/forgot-password", { email });
  const expired = tokenIn(await mail(3));
  await db.emailToken.updateMany({ where: { email }, data: { expiresAt: new Date(0) } });
  check("RESET", "an expired link is refused", (await post("/api/auth/reset-password", { token: expired, password: fresh })).status === 400);

  const other = await signUp("other-email-" + T);
  check("RESET", "changing the email needs the password", (await post("/api/auth/email", { email, password: "wrong-password" }, other)).status === 403);
  check("RESET", "and an account", (await post("/api/auth/email", { email, password })).status === 401);
  await post("/api/auth/email", { email, password }, other);
  check("RESET", "one email can't back two accounts", (await post("/api/auth/email/confirm", { token: tokenIn(await mail(4)) })).status === 409);
  check("RESET", "malformed bodies are a 400, not a 500",
    (await Promise.all([post("/api/auth/reset-password", { token: { a: 1 }, password: fresh }), post("/api/auth/email/confirm", null), post("/api/auth/forgot-password", { email: ["x"] })])).every((r) => r.status === 400));
  const flood = inbox.length;
  // All at once: one after another would miss a cap that's checked too early.
  await Promise.all(Array.from({ length: 15 }, () => post("/api/auth/forgot-password", { email })));
  await new Promise((r) => setTimeout(r, 1000));
  check("RESET", "one inbox can't be flooded", inbox.length - flood <= 5);
  const page = await req("GET", `/creator/${(await userRow()).id}`);
  check("RESET", "the email never appears on public pages", !page.text.includes(email));
  provider.close();
}

// Admin removal, when the test run knows the admin login.
if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
  const troll = await signUp("troll-" + T);
  const user = await db.user.findUnique({ where: { username: "troll-" + T } });
  const t = await mkTrack("troll-" + T, troll);
  await post(`/api/tracks/${t.slug}/like`, undefined, troll);
  await post(`/api/tracks/${t.slug}/comments`, { body: "spam" }, troll);
  check("ADMIN", "deleting an account needs an admin session", (await req("DELETE", `/api/admin/users/${user.id}`, { h: { cookie: troll } })).status === 401);
  const login = await post("/api/admin/login", { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
  const admin = login.headers.getSetCookie().find((c) => c.startsWith("trackforge-admin-session="))?.split(";")[0] ?? "";
  const page = await req("GET", "/admin", { h: { cookie: admin } });
  check("ADMIN", "the dashboard lists accounts", page.status === 200 && page.text.includes("troll-" + T));
  // Ghosts live in the racer's browser, which asks about its record by id.
  const race = (cookie, body) => post(`/api/tracks/${t.slug}/session`, body, cookie).then((r) => r.json);
  const { token } = await race(troll);
  await new Promise((r) => setTimeout(r, 2100));
  const { recordId } = (await post(`/api/tracks/${t.slug}/laptimes`, { timeMs: 3000, sessionToken: token }, troll)).json;
  check("GHOST", "a lap's record is found, signed in or out",
    Boolean(recordId) && (await race(troll, { recordId })).hasRecord === true && (await race("", { recordId })).hasRecord === true);
  check("GHOST", "nothing asked, or nonsense, never reads as deleted",
    (await Promise.all([race(troll), race("", { recordId: "a\u0000" }), race("", { recordId: { a: 1 } })])).every((r) => r.hasRecord === null));
  // A like from before accounts, by a visitor who never picked a name.
  const orphan = await db.like.create({ data: { trackId: t.id, viewerId: randomUUID() } });
  await db.track.update({ where: { id: t.id }, data: { likeCount: { increment: 1 } } });
  const unlike = (cookie) => req("DELETE", `/api/admin/likes/${orphan.id}`, { h: { cookie } });
  check("ADMIN", "deleting a like needs an admin session", (await unlike(troll)).status === 401);
  const unlikes = await Promise.all([1, 2, 3].map(() => unlike(admin)));
  check("ADMIN", "deleting a like removes just that one and counts it once",
    unlikes.map((r) => r.status).sort().join() === "200,404,404" &&
    (await db.like.count({ where: { trackId: t.id } })) === 1 && (await db.track.findUnique({ where: { id: t.id } })).likeCount === 1);
  const gone = await req("DELETE", `/api/admin/users/${user.id}`, { h: { cookie: admin } });
  const track = await db.track.findUnique({ where: { id: t.id }, include: { _count: { select: { likes: true, comments: true } } } });
  check("ADMIN", "deleting an account removes its content, keeps its tracks and signs it out",
    gone.status === 200 && track.ownerId === null && track.likeCount === 0 && track._count.likes === 0 && track._count.comments === 0 && !(await signedIn(troll)));
  check("GHOST", "once the player is deleted, their browser is told even though it's signed out",
    (await race(troll, { recordId })).hasRecord === false && (await race("", { recordId })).hasRecord === false);
}

console.log(`\n${failures === 0 ? "ALL PASS" : failures + " FAILED"}`);
await db.$disconnect();
process.exit(failures === 0 ? 0 : 1);
