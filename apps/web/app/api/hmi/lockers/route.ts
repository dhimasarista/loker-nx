import { handleHmiLockers } from "@/lib/server/hmi-routes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public, no session: locker labels and states only. */
export function GET(request: Request): Response {
  return handleHmiLockers(request);
}
