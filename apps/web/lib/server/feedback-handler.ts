import {
  getPlcLinkInfo,
  getPlcStatus,
  type ExtraFeedbackInfo,
} from "@loker/core";
import type { NextRequest } from "next/server";
import { getDb } from "./db";
import { NO_STORE } from "./http";
import { adminFrom } from "./io-handlers";

export type FeedbackView = {
  /** Extra signals are configured and the PLC link reported them. */
  readonly configured: boolean;
  readonly online: boolean;
  readonly entries: readonly ExtraFeedbackInfo[];
};

/** Read-only view of the extra feedback signals for the Sistem page. */
export function loadFeedbackView(now: Date): FeedbackView {
  const db = getDb();
  const entries = getPlcLinkInfo(db)?.extraFeedback ?? [];
  return {
    configured: entries.length > 0,
    online: getPlcStatus(db, now).online,
    entries,
  };
}

/** GET /api/system/feedback: admin only. */
export function handleGetFeedback(request: NextRequest): Response {
  const admin = adminFrom(request);
  if (admin instanceof Response) return admin;
  return Response.json(loadFeedbackView(new Date()), { headers: NO_STORE });
}
