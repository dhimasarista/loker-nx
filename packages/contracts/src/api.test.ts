import { describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  bookLockerRequestSchema,
  listLockersResponseSchema,
  loginRequestSchema,
  registerRequestSchema,
  unlockResponseSchema,
} from "./index.js";

describe("listLockersResponseSchema", () => {
  it("strips the PLC address before it reaches users", () => {
    const parsed = listLockersResponseSchema.parse({
      lockers: [
        {
          id: "A01",
          label: "Loker A01",
          status: "available",
          plcAddress: { coil: 3, doorInput: 3 },
        },
      ],
    });
    expect(parsed.lockers[0]).toEqual({
      id: "A01",
      label: "Loker A01",
      status: "available",
    });
  });
});

describe("registerRequestSchema", () => {
  const valid = {
    name: "Budi",
    email: "budi@contoh.com",
    password: "rahasia-123",
  };

  it("accepts a valid registration and normalizes the email", () => {
    const parsed = registerRequestSchema.parse({
      ...valid,
      email: "  Budi@Contoh.com ",
    });
    expect(parsed.email).toBe("budi@contoh.com");
  });

  it("rejects a password shorter than 8 characters", () => {
    const result = registerRequestSchema.safeParse({
      ...valid,
      password: "1234567",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid email", () => {
    const result = registerRequestSchema.safeParse({
      ...valid,
      email: "bukan-email",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a blank name", () => {
    const result = registerRequestSchema.safeParse({ ...valid, name: "   " });
    expect(result.success).toBe(false);
  });
});

describe("loginRequestSchema", () => {
  it("requires a non-empty password", () => {
    const result = loginRequestSchema.safeParse({
      email: "budi@contoh.com",
      password: "",
    });
    expect(result.success).toBe(false);
  });
});

describe("bookLockerRequestSchema", () => {
  it("accepts 1 to 30 days", () => {
    expect(
      bookLockerRequestSchema.safeParse({ lockerId: "A01", days: 30 }).success,
    ).toBe(true);
  });

  it("rejects 0 days", () => {
    expect(
      bookLockerRequestSchema.safeParse({ lockerId: "A01", days: 0 }).success,
    ).toBe(false);
  });

  it("rejects fractional days", () => {
    expect(
      bookLockerRequestSchema.safeParse({ lockerId: "A01", days: 1.5 }).success,
    ).toBe(false);
  });
});

describe("unlockResponseSchema", () => {
  it("accepts a queued command reference", () => {
    const result = unlockResponseSchema.safeParse({
      commandId: "0f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b",
      status: "pending",
    });
    expect(result.success).toBe(true);
  });
});

describe("apiErrorSchema", () => {
  it("accepts an error envelope", () => {
    const result = apiErrorSchema.safeParse({
      error: { code: "rate_limited", message: "Coba lagi sebentar." },
    });
    expect(result.success).toBe(true);
  });

  it("rejects an unknown error code", () => {
    const result = apiErrorSchema.safeParse({
      error: { code: "oops", message: "x" },
    });
    expect(result.success).toBe(false);
  });
});
