import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  verifyAdminCredentials,
  createAdminSessionToken,
  verifyAdminSessionToken,
} from "../../src/lib/admin-auth";

const GOOD_SECRET = "0123456789abcdef0123456789abcdef"; // 32 chars

beforeEach(() => {
  process.env.ADMIN_USERNAME = "operator";
  process.env.ADMIN_PASSWORD = "a-real-password";
  process.env.ADMIN_SESSION_SECRET = GOOD_SECRET;
  delete process.env.ADMIN_SESSION_EPOCH;
});

test("F8: rejects the shipped placeholder credentials even if sent verbatim", () => {
  process.env.ADMIN_USERNAME = "change-me";
  process.env.ADMIN_PASSWORD = "change-me";
  assert.equal(verifyAdminCredentials("change-me", "change-me"), false);
});

test("F8: accepts correct configured credentials, rejects wrong ones", () => {
  assert.equal(verifyAdminCredentials("operator", "a-real-password"), true);
  assert.equal(verifyAdminCredentials("operator", "wrong"), false);
  assert.equal(verifyAdminCredentials("nope", "a-real-password"), false);
});

test("F8: a placeholder or too-short secret can neither sign nor verify", () => {
  process.env.ADMIN_SESSION_SECRET = "change-me-to-a-long-random-string";
  assert.throws(() => createAdminSessionToken());
  // A plausibly-forged cookie must not verify under a misconfigured secret.
  assert.equal(verifyAdminSessionToken("9999999999999.deadbeef"), false);

  process.env.ADMIN_SESSION_SECRET = "tooshort";
  assert.throws(() => createAdminSessionToken());
});

test("a freshly minted session verifies", () => {
  const { token } = createAdminSessionToken();
  assert.equal(verifyAdminSessionToken(token), true);
});

test("a tampered or malformed cookie does not verify", () => {
  const { token } = createAdminSessionToken();
  // Flip the last signature character to one that is guaranteed different --
  // appending a fixed char would be a no-op whenever the signature already
  // ended in that char (~1/16 of runs), leaving the token unchanged and
  // making this assertion flaky.
  const tampered = token.slice(0, -1) + (token.at(-1) === "0" ? "1" : "0");
  assert.equal(verifyAdminSessionToken(tampered), false);
  assert.equal(verifyAdminSessionToken("garbage"), false);
  assert.equal(verifyAdminSessionToken(""), false);
  assert.equal(verifyAdminSessionToken(null), false);
});

test("an expired session does not verify", () => {
  // Build a correctly-signed but already-expired cookie by freezing Date.now.
  const realNow = Date.now;
  Date.now = () => realNow() - 8 * 24 * 60 * 60 * 1000; // issue 8 days ago
  const { token } = createAdminSessionToken(); // expiry = (now-8d)+7d = yesterday
  Date.now = realNow;
  assert.equal(verifyAdminSessionToken(token), false);
});

test("F7: bumping the epoch instantly revokes every outstanding session", () => {
  const { token } = createAdminSessionToken();
  assert.equal(verifyAdminSessionToken(token), true);
  process.env.ADMIN_SESSION_EPOCH = "2";
  assert.equal(verifyAdminSessionToken(token), false);
  // A session minted under the new epoch works again.
  const fresh = createAdminSessionToken();
  assert.equal(verifyAdminSessionToken(fresh.token), true);
});
