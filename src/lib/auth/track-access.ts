import { timingSafeStringEqual } from "@/lib/timing-safe-compare";

// Who may save or publish a track. The account that owns it, always. The
// editToken only still counts while nobody owns the track, so tracks made
// before accounts stay editable from the browser that made them; once
// claimed, the account is the only authority and an old copy of the token
// is worthless.
export function canEditTrack(
  track: { ownerId: string | null; editToken: string },
  userId: string,
  editToken: string | null
): boolean {
  if (track.ownerId !== null) return track.ownerId === userId;
  return timingSafeStringEqual(track.editToken, editToken ?? "");
}
