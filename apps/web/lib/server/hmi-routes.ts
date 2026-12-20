import { getDb } from "./db";
import { hmiScan, type HmiScanFailure } from "./hmi-scan";
import { hitHmiReadLimit, loadHmiHelp, loadHmiLockers } from "./hmi-status";
import { ERROR_STATUS, NO_STORE, clientIp, rateLimitedResponse } from "./http";

/**
 * Public HMI routes for custom clients (and the /hmi page's poll). No
 * session, no CORS: native clients do not need it and browsers on other
 * origins should not read these.
 */

/** A scan body is a few dozen bytes; anything bigger is refused unread. */
export const MAX_SCAN_BODY_BYTES = 1024;

export function handleHmiLockers(request: Request): Response {
  const db = getDb();
  const limit = hitHmiReadLimit(db, clientIp(request.headers), new Date());
  if (!limit.allowed) return rateLimitedResponse(limit.retryAfterMs);
  return Response.json(loadHmiLockers(db), { headers: NO_STORE });
}

export function handleHmiHelp(request: Request): Response {
  const db = getDb();
  const limit = hitHmiReadLimit(db, clientIp(request.headers), new Date());
  if (!limit.allowed) return rateLimitedResponse(limit.retryAfterMs);
  return Response.json(loadHmiHelp(db), { headers: NO_STORE });
}

type BodyRead =
  | { readonly kind: "json"; readonly value: unknown }
  | { readonly kind: "invalid" }
  | { readonly kind: "too_large" };

/** Reads at most MAX_SCAN_BODY_BYTES, then parses JSON. */
async function readScanBody(request: Request): Promise<BodyRead> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_SCAN_BODY_BYTES) return { kind: "too_large" };
  if (!request.body) return { kind: "invalid" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_SCAN_BODY_BYTES) {
      await reader.cancel();
      return { kind: "too_large" };
    }
    chunks.push(value);
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    return { kind: "json", value: JSON.parse(text) as unknown };
  } catch {
    return { kind: "invalid" };
  }
}

function failureResponse(failure: HmiScanFailure, status?: number): Response {
  const headers: Record<string, string> = { ...NO_STORE };
  if (failure.retryAfterMs !== undefined) {
    headers["Retry-After"] = String(
      Math.max(1, Math.ceil(failure.retryAfterMs / 1000)),
    );
  }
  return Response.json(
    {
      ok: false,
      code: failure.code,
      message: failure.message,
      hint: failure.hint,
      chooseAgain: failure.chooseAgain,
    },
    { status: status ?? ERROR_STATUS[failure.code], headers },
  );
}

const PAYLOAD_TOO_LARGE = 413;

export async function handleHmiScan(request: Request): Promise<Response> {
  const body = await readScanBody(request);
  const reply = hmiScan(
    getDb(),
    {
      body: body.kind === "json" ? body.value : undefined,
      ip: clientIp(request.headers),
    },
    new Date(),
  );
  if (!reply.ok) {
    const tooLarge =
      body.kind === "too_large" && reply.code === "validation_failed";
    return failureResponse(reply, tooLarge ? PAYLOAD_TOO_LARGE : undefined);
  }
  return Response.json({ ok: true, ...reply.outcome }, { headers: NO_STORE });
}
