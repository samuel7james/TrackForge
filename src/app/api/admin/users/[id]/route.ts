import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAdminSessionValid } from "@/lib/admin-auth";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// Removes an account with its laps, likes and comments; its sessions cascade.
// Tracks stay up with no owner (Track.ownerId is SetNull), since other
// people race on them -- delete those individually if they need to go too.
export async function DELETE(_request: Request, { params }: RouteContext) {
  if (!(await isAdminSessionValid())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (!user) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  await prisma.$transaction([
    prisma.track.updateMany({
      where: { likes: { some: { userId: id } } },
      data: { likeCount: { decrement: 1 } },
    }),
    prisma.like.deleteMany({ where: { userId: id } }),
    prisma.lapRecord.deleteMany({ where: { userId: id } }),
    prisma.comment.deleteMany({ where: { userId: id } }),
    prisma.user.delete({ where: { id } }),
  ]);
  return NextResponse.json({ ok: true });
}
