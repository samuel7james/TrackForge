"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface Comment {
  id: string;
  displayName: string;
  body: string;
  createdAt: string;
}

interface TrackEngagementProps {
  slug: string;
  /** Signed-in account, or null. */
  username: string | null;
  initialLiked: boolean;
  initialLikeCount: number;
  initialComments: Comment[];
}

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function TrackEngagement({
  slug,
  username,
  initialLiked,
  initialLikeCount,
  initialComments,
}: TrackEngagementProps) {
  const [liked, setLiked] = useState(initialLiked);
  const [likeCount, setLikeCount] = useState(initialLikeCount);
  const [isLiking, setIsLiking] = useState(false);
  const [comments, setComments] = useState(initialComments);
  const [commentBody, setCommentBody] = useState("");
  const [isCommenting, setIsCommenting] = useState(false);
  const router = useRouter();
  const signInHref = `/login?next=${encodeURIComponent(`/t/${slug}`)}`;
  const handleLike = async () => {
    if (isLiking) return;
    if (!username) {
      toast("Sign in to like tracks", {
        action: { label: "Sign in", onClick: () => router.push(signInHref) },
      });
      return;
    }
    setIsLiking(true);
    // Optimistic -- a failed toggle is rare and low-stakes, reverted below.
    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikeCount((count) => count + (nextLiked ? 1 : -1));
    try {
      const res = await fetch(`/api/tracks/${slug}/like`, { method: "POST" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setLiked(data.liked);
      setLikeCount(data.likeCount);
    } catch {
      setLiked(!nextLiked);
      setLikeCount((count) => count + (nextLiked ? -1 : 1));
    } finally {
      setIsLiking(false);
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCommenting) return;
    setIsCommenting(true);
    try {
      const res = await fetch(`/api/tracks/${slug}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: commentBody }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "Failed to post comment");
      setComments((prev) => [data, ...prev]);
      setCommentBody("");
    } catch (error) {
      // The form keeps its contents, so they can just retry.
      toast.error(error instanceof Error ? error.message : "Failed to post comment");
    } finally {
      setIsCommenting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Button
        variant={liked ? "default" : "outline"}
        className="w-fit gap-1.5"
        onClick={handleLike}
        disabled={isLiking}
      >
        <Heart className={liked ? "size-4 fill-current" : "size-4"} />
        {likeCount} like{likeCount === 1 ? "" : "s"}
      </Button>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          Comments ({comments.length})
        </h2>

        {username ? (
          <form onSubmit={handleComment} className="flex flex-col gap-2">
            <Textarea
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder={`Comment as ${username}...`}
              maxLength={500}
              rows={2}
              required
            />
            <Button type="submit" size="sm" className="w-fit" disabled={isCommenting}>
              {isCommenting ? "Posting…" : "Post comment"}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            <a href={signInHref} className="text-foreground underline underline-offset-4">
              Sign in
            </a>{" "}
            to comment.
          </p>
        )}

        <ul className="flex flex-col gap-3">
          {comments.map((comment) => (
            <li key={comment.id} className="rounded-lg border border-border/50 p-3 text-sm">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-medium">{comment.displayName}</span>
                <span className="text-xs text-muted-foreground">
                  {formatTimestamp(comment.createdAt)}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-muted-foreground">{comment.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
