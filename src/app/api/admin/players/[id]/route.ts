import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdminSessionValid } from "@/lib/admin-auth";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// Deletes a pre-accounts racer: the name reservation plus every lap, like
// and comment nobody has claimed. Rows an account has claimed belong to that
// account and are left alone -- api/admin/users/[id] removes those. Legacy
// comments never stored an id, so the name is their only link.
export async function DELETE(_request: Request, { params }: RouteContext) {
  if (!(await isAdminSessionValid())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const player = await prisma.displayName.findUnique({ where: { id } });
  if (!player) {
    return NextResponse.json({ error: "Player not found" }, { status: 404 });
  }

  const likes = await prisma.like.findMany({
    where: { viewerId: player.viewerId, userId: null },
    select: { trackId: true },
  });

  await prisma.$transaction([
    ...likes.map((like) =>
      prisma.track.update({
        where: { id: like.trackId },
        data: { likeCount: { decrement: 1 } },
      })
    ),
    prisma.like.deleteMany({ where: { viewerId: player.viewerId, userId: null } }),
    prisma.lapRecord.deleteMany({ where: { viewerId: player.viewerId, userId: null } }),
    prisma.comment.deleteMany({ where: { displayName: player.name, userId: null } }),
    prisma.displayName.delete({ where: { id } }),
  ]);

  return NextResponse.json({ ok: true });
}
