import { z } from "zod";
import { lockerIdSchema, timestampSchema } from "./primitives.js";

export const EVENT_KINDS = [
  "door_open",
  "door_closed",
  "fault",
  "plc_offline",
] as const;
export const eventKindSchema = z.enum(EVENT_KINDS);

/** Kinds that may be raised for the whole PLC rather than one locker. */
const DEVICE_WIDE_KINDS: ReadonlySet<EventKind> = new Set([
  "fault",
  "plc_offline",
]);

export const eventSchema = z
  .object({
    /** Autoincrement id, also the SSE cursor. */
    id: z.int().positive(),
    lockerId: lockerIdSchema.nullable(),
    kind: eventKindSchema,
    payload: z.record(z.string(), z.unknown()).nullable(),
    createdAt: timestampSchema,
  })
  .refine((e) => e.lockerId !== null || DEVICE_WIDE_KINDS.has(e.kind), {
    message: "door events need a lockerId",
    path: ["lockerId"],
  });

export type EventKind = z.infer<typeof eventKindSchema>;
export type LockerEvent = z.infer<typeof eventSchema>;
