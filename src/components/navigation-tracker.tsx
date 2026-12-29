"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { markInAppNavigation } from "@/lib/navigation-history";

// Mounted once in the root layout (persists across every route change,
// unlike a per-page component) -- marks the session the first time the
// pathname actually changes, i.e. a real in-app navigation happened, not
// just the initial page a browser tab landed on directly.
export function NavigationTracker() {
  const pathname = usePathname();
  const router = useRouter();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    markInAppNavigation();
  }, [pathname]);

  // Going Back can restore a page exactly as it was left, without asking the
  // server (the browser's back/forward cache, used even for no-store pages).
  // After a race that meant a track page without the lap just driven.
  // refresh() refetches the server's data and keeps client state.
  useEffect(() => {
    const refreshIfRestored = (event: PageTransitionEvent) => {
      if (event.persisted) router.refresh();
    };
    window.addEventListener("pageshow", refreshIfRestored);
    return () => window.removeEventListener("pageshow", refreshIfRestored);
  }, [router]);

  return null;
}
