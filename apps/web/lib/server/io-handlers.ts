import { getIoRequest, requestIo, type IoRequest } from "@loker/core";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "./db";
import { NO_STORE, apiError, failureResponse, isSameOrigin } from "./http";
import { MUST_CHANGE_MESSAGE, userFromCookies } from "./session";

const ioBodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("write_coil"), address: z.int() }),
  z.object({ kind: z.literal("pulse_take"), address: z.int() }),
  z.object({
    kind: z.enum(["read_inputs", "read_live"]),
    address: z.int(),
    count: z.int(),
  }),
]);

export type IoRequestView = Pick<
  IoRequest,
  "id" | "kind" | "address" | "count" | "status" | "values" | "error"
>;

export function adminFrom(
  request: NextRequest,
): Response | { id: string; role: "admin" } {
  const user = userFromCookies(request.cookies);
  if (!user) return apiError("unauthorized", "Silakan masuk dulu");
  if (user.role !== "admin") {
    return apiError("forbidden", "Hanya admin yang boleh melakukan ini");
  }
  if (user.mustChangePassword)
    return apiError("forbidden", MUST_CHANGE_MESSAGE);
  return { id: user.id, role: "admin" };
}

/** POST /api/system/io: queue a raw store/take pulse or a door/lamp read for the PLC loop. */
export async function handleCreateIo(request: NextRequest): Promise<Response> {
  const admin = adminFrom(request);
  if (admin instanceof Response) return admin;
  if (!isSameOrigin(request.headers)) {
    return apiError("forbidden", "Asal permintaan tidak sah");
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiError("validation_failed", "Body harus JSON");
  }
  const body = ioBodySchema.safeParse(raw);
  if (!body.success) {
    return apiError("validation_failed", "Permintaan I/O tidak valid");
  }
  const result = requestIo(getDb(), admin, body.data, new Date());
  if (!result.ok) return failureResponse(result);
  return Response.json(result.value, { status: 202, headers: NO_STORE });
}

/** GET /api/system/io/{id}: the page polls this until done, failed or expired. */
export function handleGetIo(request: NextRequest, id: string): Response {
  const admin = adminFrom(request);
  if (admin instanceof Response) return admin;
  const found = getIoRequest(getDb(), id, new Date());
  if (!found) return apiError("not_found", "Permintaan tidak ditemukan");
  const body: IoRequestView = {
    id: found.id,
    kind: found.kind,
    address: found.address,
    count: found.count,
    status: found.status,
    values: found.values,
    error: found.error,
  };
  return Response.json(body, { headers: NO_STORE });
}
