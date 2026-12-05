import { z } from "zod";
import {
  isAfter,
  lockerIdSchema,
  timestampSchema,
  userIdSchema,
} from "./primitives.js";

const registerAddress = z.int().min(0).max(65535);

/** Where a locker lives on the PLC. Final map is agreed in Fase 7. */
export const plcAddressSchema = z.object({
  coil: registerAddress,
  doorInput: registerAddress,
});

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

export const ASSIGNMENT_STATUSES = ["active", "released", "expired"] as const;
export const assignmentStatusSchema = z.enum(ASSIGNMENT_STATUSES);

export const assignmentSchema = z
  .object({
    id: z.string().trim().min(1),
    lockerId: lockerIdSchema,
    userId: userIdSchema,
    startsAt: timestampSchema,
    endsAt: timestampSchema,
    status: assignmentStatusSchema,
  })
  .refine((a) => isAfter(a.endsAt, a.startsAt), {
    message: "endsAt must be after startsAt",
    path: ["endsAt"],
  });

export type PlcAddress = z.infer<typeof plcAddressSchema>;
export type LockerStatus = z.infer<typeof lockerStatusSchema>;
export type Locker = z.infer<typeof lockerSchema>;
export type PublicLocker = z.infer<typeof publicLockerSchema>;
export type AssignmentStatus = z.infer<typeof assignmentStatusSchema>;
export type Assignment = z.infer<typeof assignmentSchema>;
