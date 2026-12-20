import { z } from "zod";
import { lockerIdSchema, timestampSchema, userIdSchema } from "./primitives.js";

const registerAddress = z.int().min(0).max(65535);

/** Where a locker lives on the PLC. Final map is agreed in Fase 7. */
export const plcAddressSchema = z.object({
  coil: registerAddress,
  doorInput: registerAddress,
});

/** The site has one cabinet; the HMI shows every locker on one screen. */
export const MAX_LOCKERS = 6;

/**
 * The coil column is the locker's register slot on map v2: slot s owns bits
 * 2s and 2s+1 of CMD (HR0) and FB (HR1), so it is 0..MAX_LOCKERS-1.
 */
export const lockerSlotSchema = z
  .int()
  .min(0)
  .max(MAX_LOCKERS - 1);

export const LOCKER_STATUSES = ["available", "assigned", "disabled"] as const;
export const lockerStatusSchema = z.enum(LOCKER_STATUSES);

export const lockerSchema = z.object({
  id: lockerIdSchema,
  label: z.string().trim().min(1).max(64),
  plcAddress: plcAddressSchema,
  status: lockerStatusSchema,
});

/** What users may see: no PLC wiring. */
export const publicLockerSchema = lockerSchema.omit({ plcAddress: true });

/** 'expired' only on history rows from the booking flow; nothing expires now. */
export const ASSIGNMENT_STATUSES = ["active", "released", "expired"] as const;
export const assignmentStatusSchema = z.enum(ASSIGNMENT_STATUSES);

/**
 * Where an active assignment is in the two-scan flow: first scan opens the
 * door (depositing), the door closing locks the items in (stored), the
 * second scan opens it again (retrieving), and that door closing releases
 * the locker.
 */
export const ASSIGNMENT_PHASES = [
  "depositing",
  "stored",
  "retrieving",
] as const;
export const assignmentPhaseSchema = z.enum(ASSIGNMENT_PHASES);

export const assignmentSchema = z.object({
  id: z.string().trim().min(1),
  lockerId: lockerIdSchema,
  userId: userIdSchema,
  startsAt: timestampSchema,
  status: assignmentStatusSchema,
  phase: assignmentPhaseSchema.nullable(),
  releasedAt: timestampSchema.nullable(),
});

export type PlcAddress = z.infer<typeof plcAddressSchema>;
export type LockerStatus = z.infer<typeof lockerStatusSchema>;
export type Locker = z.infer<typeof lockerSchema>;
export type PublicLocker = z.infer<typeof publicLockerSchema>;
export type AssignmentStatus = z.infer<typeof assignmentStatusSchema>;
export type AssignmentPhase = z.infer<typeof assignmentPhaseSchema>;
export type Assignment = z.infer<typeof assignmentSchema>;
