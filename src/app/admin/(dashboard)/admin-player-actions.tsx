"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

// Admin-only. "player" is a racer name from before accounts; "account" is a
// real user. See each route for exactly what it removes.
export function AdminPlayerActions({ id, kind }: { id: string; kind: "player" | "account" }) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);

  const handleDelete = async () => {
    if (
      !window.confirm(
        kind === "account"
          ? "Delete this account? This removes its lap times, likes and comments everywhere on the site. Its tracks stay up without an owner. This can't be undone."
          : "Delete this player? This removes their reserved name and unclaimed lap times, likes and comments. This can't be undone."
      )
    )
      return;
    setIsBusy(true);
    try {
      const res = await fetch(`/api/admin/${kind === "account" ? "users" : "players"}/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(body?.error ?? `Failed to delete ${kind}`);
        return;
      }
      toast.success(kind === "account" ? "Account deleted" : "Player deleted");
      router.refresh();
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Button size="xs" variant="destructive" onClick={handleDelete} disabled={isBusy}>
      Delete
    </Button>
  );
}
