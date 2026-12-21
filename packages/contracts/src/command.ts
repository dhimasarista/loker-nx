import { z } from "zod";
import {
  isAfter,
  lockerIdSchema,
  timestampSchema,
  userIdSchema,
} from "./primitives.js";

export const COMMAND_TYPES = ["unlock"] as const;
export const commandTypeSchema = z.enum(COMMAND_TYPES);

/**
 * Why a door is opened. The PLC command bit follows the app's intent, never
 * the PLC's occupied bit: store pulses M10.x, take pulses M11.x (the release
 * that clears the PLC latch and lamp), open pulses M10.x (door only).
 */
export const COMMAND_INTENTS = ["store", "take", "open"] as const;
export const commandIntentSchema = z.enum(COMMAND_INTENTS);
export type CommandIntent = z.infer<typeof commandIntentSchema>;

export const COMMAND_STATUSES = [
  "pending",
  "sent",
  "done",
  "failed",
  "expired",
] as const;
export const commandStatusSchema = z.enum(COMMAND_STATUSES);

export type CommandStatus = z.infer<typeof commandStatusSchema>;

/**
 * Allowed status moves. pending is written by web, the rest by the PLC loop.
 * done, failed and expired are terminal.
 */
const TRANSITIONS: Readonly<Record<CommandStatus, readonly CommandStatus[]>> = {
  pending: ["sent", "expired"],
  sent: ["done", "failed"],
  done: [],
  failed: [],
  expired: [],
};

export function canTransition(from: CommandStatus, to: CommandStatus): boolean {
  if (!Object.hasOwn(TRANSITIONS, from)) return false;
  return TRANSITIONS[from].includes(to);
}

export const commandSchema = z
  .object({
    id: z.uuid(),
    type: commandTypeSchema,
    lockerId: lockerIdSchema,
    requestedBy: userIdSchema,
    status: commandStatusSchema,
    error: z.string().max(500).nullable(),
    createdAt: timestampSchema,
    expiresAt: timestampSchema,
  })
  .refine((c) => isAfter(c.expiresAt, c.createdAt), {
    message: "expiresAt must be after createdAt",
    path: ["expiresAt"],
  })
  .refine((c) => (c.status === "failed") === (c.error !== null), {
    message: "error is required when failed and only then",
    path: ["error"],
  });

export type CommandType = z.infer<typeof commandTypeSchema>;
export type Command = z.infer<typeof commandSchema>;

/** Fails closed: an unparseable expiresAt counts as expired. */
export function isCommandExpired(
  command: Pick<Command, "expiresAt">,
  now: Date,
): boolean {
  const expiresAt = Date.parse(command.expiresAt);
  return Number.isNaN(expiresAt) || now.getTime() >= expiresAt;
}
