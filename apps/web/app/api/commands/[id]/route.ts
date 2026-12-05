import type { NextRequest } from "next/server";
import { handleGetCommand } from "@/lib/server/unlock-handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleGetCommand(request, id);
}
