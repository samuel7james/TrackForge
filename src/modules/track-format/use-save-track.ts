"use client";

import { useCallback } from "react";
import { useTrackStore } from "@/store/track-store";
import { editTokenStorageKey } from "./edit-token-storage";

let inFlightSave: Promise<void> | null = null;

/** The server wants a signed-in account. Kept distinct from other failures
 * so the editor can offer a sign-in dialog and then retry. */
export class NeedsAccountError extends Error {}

async function throwSaveError(res: Response): Promise<never> {
  const body = await res.json().catch(() => null);
  const message = body?.error ?? "Failed to save track";
  throw res.status === 401 ? new NeedsAccountError(message) : new Error(message);
}

async function performSave(): Promise<void> {
  const { document } = useTrackStore.getState();
  const slug = document.meta.slug || null;

  if (!slug) {
    const res = await fetch("/api/tracks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ document }),
    });
    if (!res.ok) await throwSaveError(res);
    const data = await res.json();
    useTrackStore.getState().setSlug(data.slug);
    window.history.replaceState(null, "", `/editor/${data.slug}`);
    return;
  }

  // Only browsers that built a track before accounts hold one of these, and
  // it only counts until the track is claimed. The server decides either way.
  const editToken = localStorage.getItem(editTokenStorageKey(slug));
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (editToken) headers["X-Edit-Token"] = editToken;
  const res = await fetch(`/api/tracks/${slug}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ document: useTrackStore.getState().document }),
  });
  if (!res.ok) await throwSaveError(res);
}

export function useSaveTrack() {
  return useCallback(async () => {
    if (inFlightSave) {
      await inFlightSave.catch(() => {});
    }
    const promise = performSave();
    inFlightSave = promise;
    try {
      await promise;
    } finally {
      if (inFlightSave === promise) inFlightSave = null;
    }
  }, []);
}
