import { test } from "node:test";
import assert from "node:assert/strict";
import { usernameKey, validatePassword, validateUsername } from "../../src/lib/auth/username";
import { hashPassword, verifyPassword } from "../../src/lib/auth/password";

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
