"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { editTokenStorageKey } from "@/modules/track-format/edit-token-storage";

const TOKEN_PREFIX = editTokenStorageKey("");

function readLocalTracks(): { slug: string; editToken: string }[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(TOKEN_PREFIX))
      .map((key) => ({ slug: key.slice(TOKEN_PREFIX.length), editToken: localStorage.getItem(key) ?? "" }));
  } catch {
    return []; // storage unavailable
  }
}

const noSubscription = () => () => {};

// Always an explicit click, never automatic on sign-in: on a shared
// computer, signing in must not sweep up someone else's laps and tracks.
export function ClaimBrowserData({ racerName, laps, likes }: { racerName: string | null; laps: number; likes: number }) {
  const router = useRouter();
  const [isClaiming, setIsClaiming] = useState(false);
  const localTracks = useSyncExternalStore(noSubscription, () => readLocalTracks().length, () => 0);

  if (laps + likes + localTracks === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing to add from this browser. Raced or built tracks somewhere else? Sign in on that
        browser to add them. If its cookies and site data were cleared, those records can&apos;t be
        recovered.
      </p>
    );
  }

  const claim = async () => {
    setIsClaiming(true);
    try {
      const res = await fetch("/api/auth/claim-legacy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tracks: readLocalTracks() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? "Couldn't add them");
        return;
      }
      toast.success(`Added ${body.laps} lap records, ${body.tracks} tracks and ${body.likes} likes`);
      router.refresh();
    } catch {
      toast.error("Couldn't reach the server");
    } finally {
      setIsClaiming(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">
        This browser has {laps} unclaimed lap records and {likes} likes
        {racerName ? <> from racing as <strong className="text-foreground">{racerName}</strong></> : null}, and
        edit access to {localTracks} tracks. Only add them if they&apos;re yours. This can&apos;t be undone.
      </p>
      <Button onClick={claim} disabled={isClaiming}>
        {isClaiming ? "Adding…" : "Add to my account"}
      </Button>
    </div>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const signOut = async () => {
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      toast.error("Couldn't sign out");
      return;
    }
    router.push("/login");
    router.refresh();
  };
  return (
    <Button variant="outline" onClick={signOut}>
      Sign out
    </Button>
  );
}
