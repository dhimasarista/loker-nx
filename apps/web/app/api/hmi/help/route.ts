import { handleHmiHelp } from "@/lib/server/hmi-routes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public, no session: the Bantuan texts the admin saved. */
export function GET(request: Request): Response {
  return handleHmiHelp(request);
}
