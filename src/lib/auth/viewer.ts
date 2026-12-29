import { cookies } from "next/headers";
import { VIEWER_ID_COOKIE } from "@/lib/anonymous-id";
import { getCurrentUser, type CurrentUser } from "./session";

export interface Viewer {
  user: CurrentUser | null;
  /** The pre-accounts browser id. Read-only now: nothing new is written
   * under it, it only recognizes rows this browser made before accounts. */
  legacyViewerId: string;
}

export async function getViewer(): Promise<Viewer> {
  const [store, user] = await Promise.all([cookies(), getCurrentUser()]);
  return { user, legacyViewerId: store.get(VIEWER_ID_COOKIE)?.value ?? "" };
}

/** Prisma filter for the LapRecord/Like rows that count as this viewer's:
 * the account's when signed in, otherwise the browser's unclaimed ones. */
export function ownRows({ user, legacyViewerId }: Viewer) {
  return user ? { userId: user.id } : { userId: null, viewerId: legacyViewerId };
}

export function isOwnRow({ user, legacyViewerId }: Viewer, row: { userId: string | null; viewerId: string }): boolean {
  if (user) return row.userId === user.id;
  return row.userId === null && legacyViewerId !== "" && row.viewerId === legacyViewerId;
}

/** `viewerId` is still NOT NULL and unique per track until phase 5 drops it,
 * so account-owned rows get a value no browser id (a UUID) can collide with. */
export function accountViewerId(userId: string): string {
  return `account:${userId}`;
}
