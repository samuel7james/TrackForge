import { hash, verify } from "@node-rs/argon2";

// OWASP's recommended argon2id floor. argon2id is this library's default
// algorithm; the parameters are explicit so a library update can't quietly
// weaken them.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

let dummyHash: Promise<string> | null = null;

// Pass null when the username doesn't exist. It still does a full verify
// against a throwaway hash, so response time doesn't reveal which usernames
// have accounts.
export async function verifyPassword(passwordHash: string | null, password: string): Promise<boolean> {
  dummyHash ??= hashPassword("no-such-account");
  const matches = await verify(passwordHash ?? (await dummyHash), password);
  return passwordHash !== null && matches;
}
