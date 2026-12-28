import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DAILY_CHALLENGE_SLUG } from "@/server/daily-challenge";
import { DiscoverControls } from "@/modules/discover/discover-controls";
import { TrackCard } from "@/modules/track/track-card";
import { PublicNav } from "@/modules/track/public-nav";
import { BackButton } from "@/components/ui/back-button";

interface DiscoverPageProps {
  searchParams: Promise<{ sort?: string; q?: string }>;
}

const SORTS = ["new", "played", "top"] as const;
type Sort = (typeof SORTS)[number];

function isSort(value: string | undefined): value is Sort {
  return SORTS.includes(value as Sort);
}

export default async function DiscoverPage({ searchParams }: DiscoverPageProps) {
  const { sort: rawSort, q } = await searchParams;
  const sort = isSort(rawSort) ? rawSort : "new";
  // Strip control characters (notably the NUL byte) before the query reaches
  // Postgres -- an unsanitized %00 in ?q= made the text search throw
  // "invalid byte sequence for encoding UTF8" and 500 the page.
  const query = (q ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();

  const orderBy: Prisma.TrackOrderByWithRelationInput =
    sort === "played"
      ? { playCount: "desc" }
      : sort === "top"
        ? { likeCount: "desc" }
        : { createdAt: "desc" };

  const where: Prisma.TrackWhereInput = {
    isPublished: true,
    // The daily challenge isn't a track anyone made -- it has its own
    // dedicated /challenge page, not a Discover card.
    slug: { not: DAILY_CHALLENGE_SLUG },
    ...(query && {
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { description: { contains: query, mode: "insensitive" } },
        { tags: { has: query.toLowerCase() } },
      ],
    }),
  };

  const tracks = await prisma.track.findMany({
    where,
    orderBy,
    take: 24,
    select: {
      slug: true,
      name: true,
      description: true,
      tags: true,
      playCount: true,
      likeCount: true,
      difficulty: true,
    },
  });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-16">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <BackButton />
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              TrackForge
            </span>
            <h1 className="text-3xl font-semibold tracking-tight">Discover tracks</h1>
          </div>
        </div>
        <PublicNav current="/discover" />
      </div>

      <DiscoverControls sort={sort} query={query} />

      {tracks.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          {query ? `No published tracks match "${query}".` : "No published tracks yet."}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tracks.map((track, index) => (
            <TrackCard key={track.slug} track={track} index={index} />
          ))}
        </div>
      )}
    </div>
  );
}
