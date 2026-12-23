import { z } from "zod";
import { commandStatusSchema } from "./command.js";
import { publicLockerSchema } from "./locker.js";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** NIM length bounds; change here to adapt to another campus. */
export const NIM_MIN_LENGTH = 5;
export const NIM_MAX_LENGTH = 20;

/** Digits only, kept as text so leading zeros survive. */
export const nimSchema = z
  .string()
  .trim()
  .regex(/^[0-9]+$/)
  .min(NIM_MIN_LENGTH)
  .max(NIM_MAX_LENGTH);

export const MIN_PASSWORD_LENGTH = 8;

export const registerRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: emailSchema.optional(),
    nim: nimSchema.optional(),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(128),
  })
  .refine((value) => value.email !== undefined || value.nim !== undefined, {
    path: ["email"],
  });

/** An identifier with "@" is an email, anything else a NIM. */
const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .transform((value, ctx) => {
    const kind = value.includes("@") ? "email" : "nim";
    const parsed = (kind === "email" ? emailSchema : nimSchema).safeParse(
      value,
    );
    if (!parsed.success) {
      ctx.addIssue({ code: "custom", message: "invalid" });
      return z.NEVER;
    }
    return { kind, value: parsed.data } as const;
  });

/**
 * One field for both. The result carries the normalized identifier and which
 * kind it is.
 */
export const loginRequestSchema = z
  .object({
    identifier: identifierSchema,
    password: z.string().min(1).max(128),
  })
  .transform((value) => ({
    kind: value.identifier.kind,
    identifier: value.identifier.value,
    password: value.password,
  }));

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
  "door_open",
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
export type ListLockersResponse = z.infer<typeof listLockersResponseSchema>;
export type UnlockResponse = z.infer<typeof unlockResponseSchema>;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiError = z.infer<typeof apiErrorSchema>;
