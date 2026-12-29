"use client";

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Bookmark, Copy, Pencil, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { editTokenStorageKey } from "@/modules/track-format/edit-token-storage";
import { useIsBookmarked } from "@/modules/bookmarks/use-bookmarks";
import { toggleBookmark } from "@/modules/bookmarks/bookmarks-storage";

interface PublicTrackActionsProps {
  slug: string;
  name: string;
  isPublished: boolean;
  /** The signed-in account owns this track (decided on the server). */
  ownsTrack: boolean;
}

const noSubscription = () => () => {};

// Tracks from before accounts are recognized by the edit token their browser
// still holds in localStorage. useSyncExternalStore (rather than an effect +
// setState) is the correct tool for reading a browser-only API that also
// needs a safe SSR snapshot. Only decides which buttons show; the API
// enforces who may edit.
export function PublicTrackActions({ slug, name, isPublished, ownsTrack }: PublicTrackActionsProps) {
  const holdsEditToken = useSyncExternalStore(
    noSubscription,
    () => Boolean(localStorage.getItem(editTokenStorageKey(slug))),
    () => false
  );
  const isOwner = ownsTrack || holdsEditToken;
  const bookmarked = useIsBookmarked(slug);

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/t/${slug}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  };

  const handleBookmark = () => {
    toggleBookmark(slug, name);
    toast.success(bookmarked ? "Removed from bookmarks" : "Bookmarked");
  };

  if (!isPublished) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 bg-card/60 p-4 text-sm text-muted-foreground">
        {isOwner ? (
          <>
            <span>This track isn&apos;t published yet — only you can see this page.</span>
            <Button
              size="sm"
              variant="outline"
              nativeButton={false}
              // Plain <a>, not next/link -- see track-card.tsx's note on
              // why every per-track navigation had to become a real full
              // page load rather than trusting any client-side cache.
              render={<a href={`/editor/${slug}`} />}
            >
              Open editor
            </Button>
          </>
        ) : (
          <span>This track hasn&apos;t been published yet.</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        nativeButton={false}
        // Plain <a>, not next/link -- see "Open editor" above.
        render={<a href={`/editor/${slug}?autoplay=1`} />}
        className="gap-1.5"
      >
        <Play className="size-4" />
        Play
      </Button>
      <Button variant="outline" onClick={handleCopyLink} className="gap-1.5">
        <Copy className="size-4" />
        Copy link
      </Button>
      {isOwner && (
        <Button variant="outline" nativeButton={false} render={<a href={`/editor/${slug}`} />} className="gap-1.5">
          <Pencil className="size-4" />
          Edit
        </Button>
      )}
      <Button
        variant={bookmarked ? "default" : "outline"}
        onClick={handleBookmark}
        className="gap-1.5"
      >
        <Bookmark className={bookmarked ? "size-4 fill-current" : "size-4"} />
        {bookmarked ? "Bookmarked" : "Bookmark"}
      </Button>
    </div>
  );
}
