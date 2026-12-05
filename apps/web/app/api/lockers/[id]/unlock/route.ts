import type { NextRequest } from "next/server";
import { handleUnlock } from "@/lib/server/unlock-handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleUnlock(request, id);
}
