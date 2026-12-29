import { test } from "node:test";
import assert from "node:assert/strict";
import { usernameKey, validatePassword, validateUsername } from "../../src/lib/auth/username";
import { validateEmail } from "../../src/lib/auth/email";
import { hashPassword, verifyPassword } from "../../src/lib/auth/password";
import { canEditTrack } from "../../src/lib/auth/track-access";
import { safeNextPath } from "../../src/lib/safe-next-path";

test("usernames: look-alikes share one key", () => {
  assert.equal(usernameKey("Samuel"), usernameKey(" sAMUEL "));
  assert.equal(usernameKey("Ｓamuel"), usernameKey("samuel")); // full-width S
  assert.notEqual(usernameKey("samuel"), usernameKey("samuel2"));
});

test("usernames: trims, and rejects empty, long, invisible and reserved names", () => {
  assert.deepEqual(validateUsername("  Sam R  "), { username: "Sam R" });
  for (const bad of ["", "   ", "a".repeat(41), "a\u0000b", "sam\u200Buel", "a\u202Eb", "System", "ADMIN", null, 5]) {
    assert.ok("error" in validateUsername(bad), JSON.stringify(bad));
  }
});

test("emails: normalized, and nothing that isn't one address", () => {
  assert.deepEqual(validateEmail("  Sam@Example.COM "), { email: "sam@example.com" });
  for (const bad of ["", "sam", "sam@host", "a@b.c, d@e.f", "a@b.c\nBcc: d@e.f", "Sam <a@b.c>", "a\u0000@b.co", `${"a".repeat(250)}@b.co`, null, ["a@b.co"]]) {
    assert.ok("error" in validateEmail(bad), JSON.stringify(bad));
  }
});

test("passwords: length bounds", () => {
  assert.ok("error" in validatePassword("short"));
  assert.ok("error" in validatePassword("a".repeat(129)));
  assert.ok("error" in validatePassword(undefined));
  assert.ok("password" in validatePassword("long enough"));
});

test("passwords: argon2id round trip, and a missing account never verifies", async () => {
  const hashed = await hashPassword("correct horse");
  assert.match(hashed, /^\$argon2id\$/);
  assert.equal(await verifyPassword(hashed, "correct horse"), true);
  assert.equal(await verifyPassword(hashed, "wrong horse"), false);
  assert.equal(await verifyPassword(null, "no-such-account"), false);
});

test("sign-in redirect: stays on this site", () => {
  assert.equal(safeNextPath("/t/some-track?x=1"), "/t/some-track?x=1");
  for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/.//evil.com", "javascript:alert(1)", "t/x", "", undefined, ["/a"]]) {
    assert.equal(safeNextPath(bad), null, String(bad));
  }
});

test("track access: the owner always, the token only while unowned", () => {
  assert.equal(canEditTrack({ ownerId: "a", editToken: "tok" }, "a", null), true);
  assert.equal(canEditTrack({ ownerId: "a", editToken: "tok" }, "b", "tok"), false);
  assert.equal(canEditTrack({ ownerId: null, editToken: "tok" }, "b", "tok"), true);
  assert.equal(canEditTrack({ ownerId: null, editToken: "tok" }, "b", "bad"), false);
  assert.equal(canEditTrack({ ownerId: null, editToken: "tok" }, "b", null), false);
});
