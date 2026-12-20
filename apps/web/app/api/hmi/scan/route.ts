import { handleHmiScan } from "@/lib/server/hmi-routes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public scan for custom HMI clients; the barcode is the gate. */
export function POST(request: Request): Promise<Response> {
  return handleHmiScan(request);
}
