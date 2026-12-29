"use client";

import { useEffect, useRef } from "react";
import { useTrackStore } from "@/store/track-store";
import { useSaveTrack } from "./use-save-track";

const AUTOSAVE_DEBOUNCE_MS = 4000;

/** `enabled` is false whenever a save is known to be refused (signed out,
 * someone else's track, the system-owned daily challenge), so editing one of
 * those doesn't fire a stream of failing requests. */
export function useAutosave(enabled: boolean) {
  const saveTrack = useSaveTrack();
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const unsubscribe = useTrackStore.subscribe((state, prevState) => {
      if (state.document === prevState.document) return;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => {
        saveTrack().catch(() => {
          // Silent — the explicit Save button surfaces failures.
        });
      }, AUTOSAVE_DEBOUNCE_MS);
    });

    return () => {
      unsubscribe();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [saveTrack, enabled]);
}
