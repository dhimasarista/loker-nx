import {
  isCommandExpired,
  lockerIdSchema,
  type UnlockResponse,
} from "@loker/contracts";
import {
  RATE_LIMITS,
  getActiveAssignment,
  getPresenceSettings,
  getCommand,
  hitRateLimit,
  requestUnlock,
} from "@loker/core";
import type { NextRequest } from "next/server";
import { getDb } from "./db";
import {
  NO_STORE,
  apiError,
  clientIp,
  failureResponse,
  isSameOrigin,
  rateLimitedResponse,
} from "./http";
import { GEO_COOKIE, PRESENCE_COOKIE } from "./presence";
import { PRESENCE_MESSAGE, evaluatePresence } from "./presence-policy";
import { MUST_CHANGE_MESSAGE, userFromCookies } from "./session";

const UNAUTHORIZED_MESSAGE = "Silakan masuk dulu";
export const NO_PRESENCE_MESSAGE = PRESENCE_MESSAGE.qr;

/**
 * Order: session (and no pending temporary password), same origin,
 * presence (every check an admin switched on), rate limit, then core.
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
  const presence = evaluatePresence(getPresenceSettings(db), {
    qrToken: request.cookies.get(PRESENCE_COOKIE)?.value,
    geoToken: request.cookies.get(GEO_COOKIE)?.value,
    ip: clientIp(request.headers),
    now,
  });
  const missing = presence.missing[0];
  if (missing) return apiError("forbidden", PRESENCE_MESSAGE[missing]);
  const limit = hitRateLimit(db, `unlock:${user.id}`, RATE_LIMITS.unlock, now);
  if (!limit.allowed) return rateLimitedResponse(limit.retryAfterMs);
  const lockerId = lockerIdSchema.safeParse(rawId);
  if (!lockerId.success) {
    return apiError("validation_failed", "ID loker tidak valid");
  }
  const result = requestUnlock(db, user, lockerId.data, now);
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
 * Own commands only (or any command for the user's current locker, since
 * double taps are de-duplicated); admins see all. A pending command past its
 * expiry is reported as expired even before the PLC loop marks it.
 */
export function handleGetCommand(request: NextRequest, id: string): Response {
  const user = userFromCookies(request.cookies);
  if (!user) return apiError("unauthorized", UNAUTHORIZED_MESSAGE);
  const db = getDb();
  const now = new Date();
  const command = getCommand(db, id);
  const visible =
    command !== null &&
    (user.role === "admin" ||
      command.requestedBy === user.id ||
      getActiveAssignment(db, user.id, now)?.lockerId === command.lockerId);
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
