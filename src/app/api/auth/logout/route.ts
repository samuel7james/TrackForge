import { NextResponse } from "next/server";
import { endSession } from "@/lib/auth/session";
import { isSameOriginRequest } from "@/lib/same-origin";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await endSession();
  return NextResponse.json({ ok: true });
}
