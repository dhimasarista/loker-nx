import { z } from "zod";
import { commandStatusSchema } from "./command.js";
import { publicLockerSchema } from "./locker.js";
import { lockerIdSchema } from "./primitives.js";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_BOOKING_DAYS = 30;

export const registerRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  password: z.string().min(MIN_PASSWORD_LENGTH).max(128),
});

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const bookLockerRequestSchema = z.object({
  lockerId: lockerIdSchema,
  days: z.int().min(1).max(MAX_BOOKING_DAYS),
});

export const listLockersResponseSchema = z.object({
  lockers: z.array(publicLockerSchema),
});

export const unlockResponseSchema = z.object({
  commandId: z.uuid(),
  status: commandStatusSchema,
});

export const API_ERROR_CODES = [
  "validation_failed",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "rate_limited",
  "device_offline",
  "internal",
] as const;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string().min(1),
  }),
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type BookLockerRequest = z.infer<typeof bookLockerRequestSchema>;
export type ListLockersResponse = z.infer<typeof listLockersResponseSchema>;
export type UnlockResponse = z.infer<typeof unlockResponseSchema>;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiError = z.infer<typeof apiErrorSchema>;
