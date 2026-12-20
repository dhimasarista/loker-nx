import {
  isCommandExpired,
  lockerIdSchema,
  type UnlockResponse,
} from "@loker/contracts";
import {
  RATE_LIMITS,
  getCommand,
  hitRateLimit,
  requestAdminUnlock,
} from "@loker/core";
import type { NextRequest } from "next/server";
import { getDb } from "./db";
import {
  NO_STORE,
  apiError,
  failureResponse,
  isSameOrigin,
  rateLimitedResponse,
} from "./http";
import { MUST_CHANGE_MESSAGE, userFromCookies } from "./session";

const UNAUTHORIZED_MESSAGE = "Silakan masuk dulu";

/**
 * The Buka button in the admin locker table. Users never open a locker from
 * the web: their doors open through the barcode scan at the station.
 * Order: session (and no pending temporary password), same origin, rate
 * limit, locker id, then core (which refuses non-admins and writes the audit).
 */
export function handleUnlock(request: NextRequest, rawId: string): Response {
  const user = userFromCookies(request.cookies);
  if (!user) return apiError("unauthorized", UNAUTHORIZED_MESSAGE);
  if (user.mustChangePassword)
    return apiError("forbidden", MUST_CHANGE_MESSAGE);
  if (!isSameOrigin(request.headers)) {
    return apiError("forbidden", "Asal permintaan tidak sah");
  }
  const now = new Date();
  const db = getDb();
  const limit = hitRateLimit(db, `unlock:${user.id}`, RATE_LIMITS.unlock, now);
  if (!limit.allowed) return rateLimitedResponse(limit.retryAfterMs);
  const lockerId = lockerIdSchema.safeParse(rawId);
  if (!lockerId.success) {
    return apiError("validation_failed", "ID loker tidak valid");
  }
  const result = requestAdminUnlock(db, user, lockerId.data, now);
  if (!result.ok) return failureResponse(result);
  const body: UnlockResponse = result.value;
  return Response.json(body, { status: 202, headers: NO_STORE });
}

export type CommandView = {
  readonly id: string;
  readonly lockerId: string;
  readonly status: UnlockResponse["status"];
  readonly error: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
};

/**
 * Admins see every command, anyone else only the ones they requested. A
 * pending command past its expiry is reported as expired even before the
 * PLC loop marks it.
 */
export function handleGetCommand(request: NextRequest, id: string): Response {
  const user = userFromCookies(request.cookies);
  if (!user) return apiError("unauthorized", UNAUTHORIZED_MESSAGE);
  const now = new Date();
  const command = getCommand(getDb(), id);
  const visible =
    command !== null &&
    (user.role === "admin" || command.requestedBy === user.id);
  if (!command || !visible) {
    return apiError("not_found", "Perintah tidak ditemukan");
  }
  const expired =
    command.status === "pending" && isCommandExpired(command, now);
  const body: CommandView = {
    id: command.id,
    lockerId: command.lockerId,
    status: expired ? "expired" : command.status,
    error: command.error,
    createdAt: command.createdAt,
    expiresAt: command.expiresAt,
  };
  return Response.json(body, { headers: NO_STORE });
}
