import { handleKioskLockers } from "@/lib/server/kiosk-handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request): Response {
  return handleKioskLockers(request);
}
