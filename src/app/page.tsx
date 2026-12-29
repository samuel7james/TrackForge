import Link from "next/link";
import { Compass, Sparkles, Trophy, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/session";

export default async function Home() {
  const user = await getCurrentUser();
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center gap-8 px-6 text-center">
      <div className="absolute left-4 top-4 flex gap-2 sm:left-6 sm:top-6">
        {user ? (
          <Button size="sm" variant="outline" className="max-w-40 gap-1.5" nativeButton={false} render={<Link href="/account" />}>
            <UserRound className="size-4 shrink-0" />
            <span className="truncate">{user.username}</span>
          </Button>
        ) : (
          <>
            <Button size="sm" nativeButton={false} render={<Link href="/register" />}>
              Sign up
            </Button>
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/login" />}>
              Sign in
            </Button>
          </>
        )}
      </div>
      <p className="absolute right-4 top-4 animate-in fade-in fill-mode-both text-sm text-muted-foreground duration-700 sm:right-6 sm:top-6">
        Built by{" "}
        <a
          href="https://www.samueljames.dev/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-primary"
        >
          Samuel James
        </a>
      </p>
      <div className="flex animate-in fade-in slide-in-from-bottom-4 flex-col items-center gap-4 duration-700">
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
          TrackForge
        </h1>
        <p className="max-w-md text-balance text-lg text-muted-foreground">
          Design race tracks and drive them instantly all in the browser.
        </p>
        {!user && (
          <p className="max-w-md text-balance text-sm text-muted-foreground">
            Drive without an account. Sign up free to save your lap times and tracks on every device.
          </p>
        )}
      </div>
      <div
        className="flex animate-in fade-in slide-in-from-bottom-4 fill-mode-both flex-col items-center gap-3 duration-700 sm:flex-row"
        style={{ animationDelay: "150ms" }}
      >
        <Button
          size="lg"
          className="gap-2 transition-transform hover:scale-105"
          nativeButton={false}
          render={<Link href="/editor/new" />}
        >
          <Sparkles className="size-4" />
          Create a new track
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="gap-2 transition-transform hover:scale-105"
          nativeButton={false}
          render={<Link href="/discover" />}
        >
          <Compass className="size-4" />
          Discover tracks
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="gap-2 transition-transform hover:scale-105"
          nativeButton={false}
          // Plain <a>, not next/link -- /challenge's content changes day to
          // day at this same fixed URL, same reasoning as track-card.tsx's
          // links (a prefetched snapshot from before the day rolled over
          // is the exact bug that fix was for).
          render={<a href="/challenge" />}
        >
          <Trophy className="size-4" />
          Drive today&apos;s challenge
        </Button>
      </div>
    </div>
  );
}
