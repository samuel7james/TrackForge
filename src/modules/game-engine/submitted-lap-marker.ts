// Remembers which leaderboard record this browser's best lap became, for a
// given track layout.
//
// Without it, "the server has no record for you" is ambiguous: it's also
// true for someone who only ever tested the track in the editor (those
// sessions never submit), and for anyone whose submission failed on the
// network. Clearing a ghost on that signal alone would throw away laps
// that were never on the leaderboard to begin with.
//
// With it, the pairing is unambiguous -- that record existed, and now
// doesn't, so it was deleted -- which is the only case the ghost should be
// dropped for. The record's own id, so the answer is the same whoever is
// signed in, or nobody: deleting a player also signs them out. Keyed by layout fingerprint alongside trackId for the same reason
// the ghost and best-lap keys are: an edited track is a different race.
const STORAGE_PREFIX = "racing.submitted.";

function storageKey(trackId: string | null, cellsFingerprint: string): string {
  return STORAGE_PREFIX + (trackId || "default") + "." + cellsFingerprint;
}

export function markLapSubmitted(trackId: string | null, cellsFingerprint: string, recordId: string) {
  try {
    localStorage.setItem(storageKey(trackId, cellsFingerprint), recordId);
  } catch {
    // storage unavailable -- the ghost just won't be auto-cleared later
  }
}

export function submittedRecordId(trackId: string | null, cellsFingerprint: string): string | null {
  try {
    return localStorage.getItem(storageKey(trackId, cellsFingerprint));
  } catch {
    return null;
  }
}

export function clearSubmittedLapMark(trackId: string | null, cellsFingerprint: string) {
  try {
    localStorage.removeItem(storageKey(trackId, cellsFingerprint));
  } catch {
    // storage unavailable -- nothing to clear
  }
}

const RESET_KEY = "racing.reset";
const RESET_ID = "2026-12-29.2";

// Every leaderboard was wiped on this date, but the ghosts and best laps from
// before it carry no record id, so the check above can't reach them. Nor can
// it spot a guest's lap saved over an account's, from when guests' laps were
// still saved (the ".2"). Clears them once per browser. Change the id to do
// it again.
export function clearLapsFromBeforeReset() {
  try {
    if (localStorage.getItem(RESET_KEY) === RESET_ID) return;
    for (const key of Object.keys(localStorage)) {
      if (/^racing\.(bestGhost|bestLap|submitted)\./.test(key)) localStorage.removeItem(key);
    }
    localStorage.setItem(RESET_KEY, RESET_ID);
  } catch {
    // storage unavailable -- nothing to clear
  }
}
