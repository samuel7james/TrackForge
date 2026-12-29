import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdminSessionValid } from "@/lib/admin-auth";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// Site-wide like moderation. The only way to remove a like left before
// accounts by a visitor who never claimed a racer name: deleting a player or
// an account removes that person's likes, and those visitors are neither.
export async function DELETE(_request: Request, { params }: RouteContext) {
  if (!(await isAdminSessionValid())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const like = await prisma.like.findUnique({ where: { id }, select: { trackId: true } });
  // deleteMany's count decides whether likeCount moves, so two clicks at
  // once can't take it down twice for one like.
  const deleted =
    like !== null &&
    (await prisma.$transaction(async (tx) => {
      const { count } = await tx.like.deleteMany({ where: { id } });
      if (count === 0) return false;
      await tx.track.update({ where: { id: like.trackId }, data: { likeCount: { decrement: 1 } } });
      return true;
    }));
  if (!deleted) return NextResponse.json({ error: "Like not found" }, { status: 404 });

  return NextResponse.json({ ok: true });
}
