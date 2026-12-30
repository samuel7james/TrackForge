"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Maximize, Minimize } from "lucide-react";
import { useIsTouchDevice } from "@/hooks/use-is-touch-device";

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}
const noSubscription = () => () => {};

async function enterFullscreenLandscape() {
  try {
    // The whole page, not the canvas: anything outside the fullscreen element
    // isn't drawn, which would drop the header and every toast.
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    // Browsers only allow the lock once fullscreen, and drop it on exit.
    // Missing from TypeScript's DOM types, and from Safari on iPad, which
    // still goes fullscreen and leaves turning the device to the player.
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: "landscape") => Promise<void>;
    };
    await orientation.lock?.("landscape");
  } catch {
    // Refused by the browser -- the race carries on as it was.
  }
}

// Touch only. Not shown where the browser can't do it, which includes Safari
// on iPhone: a button that does nothing is worse than none.
export function FullscreenButton() {
  const isTouchDevice = useIsTouchDevice();
  const isSupported = useSyncExternalStore(noSubscription, () => document.fullscreenEnabled === true, () => false);
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenElement !== null,
    () => false
  );

  // Leaving the race gives the phone back its normal screen and rotation.
  useEffect(
    () => () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    },
    []
  );

  if (!isTouchDevice || !isSupported) return null;

  const Icon = isFullscreen ? Minimize : Maximize;
  return (
    <button
      type="button"
      aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      // Beside the session-stats button, which holds the corner on touch.
      className="pointer-events-auto absolute top-20 right-14 z-10 flex size-9 items-center justify-center rounded-full border border-border/50 bg-card/80 text-foreground shadow-lg backdrop-blur-xl active:bg-card"
      onClick={() => {
        if (isFullscreen) document.exitFullscreen().catch(() => {});
        else void enterFullscreenLandscape();
      }}
    >
      <Icon className="size-4" />
    </button>
  );
}
