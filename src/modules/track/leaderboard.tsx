"use client";

import { Trophy } from "lucide-react";
import { formatLapTime } from "@/modules/game-engine/lap-timer";

export interface LeaderboardEntry {
  rank: number;
  displayName: string;
  timeMs: number;
  isViewer: boolean;
}

export interface LeaderboardOwnEntry {
  rank: number;
  displayName: string;
  timeMs: number;
}

interface LeaderboardProps {
  entries: LeaderboardEntry[];
  own: LeaderboardOwnEntry | null;
  /** Set for signed-out viewers: where to return them after signing in. */
  signInNext: string | null;
}

// Server-rendered initial data (see t/[slug]/page.tsx's own fetch, same
// Promise.all block that already fetches likes/comments) -- no client
// refetch on mount, since a fresh submission during play already shows its
// own toast (engine-core.ts) and this list is naturally current again on
// the next page load. `own` covers "you're #47" even when outside the
// rendered top N, same reasoning the API route itself documents.
//
// Read-only, including for the track's own owner -- deleting a lap time
// (even your own track's) is a moderation power reserved for the admin
// dashboard, not something a track owner gets to exercise over other
// racers' scores.
export function Leaderboard({ entries, own, signInNext }: LeaderboardProps) {
  // Said before the race, not only after it, so nobody drives their best lap
  // and then learns it couldn't be saved.
  const signInHint = signInNext && (
    <p className="text-sm text-muted-foreground">
      <a
        href={`/login?next=${encodeURIComponent(signInNext)}`}
        className="text-foreground underline underline-offset-4"
      >
        Sign in
      </a>{" "}
      before you race to save your times.
    </p>
  );

  if (entries.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Leaderboard</h2>
        {signInHint}
        <p className="text-sm text-muted-foreground">
          No lap times yet — be the first to set one.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-muted-foreground">Leaderboard</h2>
      {signInHint}
      <ol className="flex flex-col gap-1.5">
        {entries.map((entry) => (
          <li
            key={entry.rank}
            className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${
              entry.isViewer
                ? "border-primary/40 bg-primary/10"
                : "border-border/50"
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="w-5 text-right tabular-nums text-muted-foreground">
                {entry.rank}
              </span>
              {entry.rank === 1 && <Trophy className="size-3.5 text-amber-400" />}
              <span className="font-medium">{entry.displayName}</span>
            </span>
            <span className="tabular-nums text-muted-foreground">
              {formatLapTime(entry.timeMs / 1000)}
            </span>
          </li>
        ))}
      </ol>

      {own && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
          <span className="flex items-center gap-2">
            <span className="w-5 text-right tabular-nums text-muted-foreground">
              {own.rank}
            </span>
            <span className="font-medium">{own.displayName}</span>
          </span>
          <span className="tabular-nums text-muted-foreground">
            {formatLapTime(own.timeMs / 1000)}
          </span>
        </div>
      )}
    </div>
  );
}
