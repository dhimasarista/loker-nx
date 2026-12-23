import { describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  listLockersResponseSchema,
  NIM_MAX_LENGTH,
  NIM_MIN_LENGTH,
  loginRequestSchema,
  nimSchema,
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

describe("nimSchema", () => {
  it("keeps digits as text, leading zeros included", () => {
    expect(nimSchema.parse("  0012345 ")).toBe("0012345");
  });

  it.each(["12a45", "12 345", "12-345", "", "1234", "٣٤٥٦٧"])(
    "rejects %j",
    (value) => {
      expect(nimSchema.safeParse(value).success).toBe(false);
    },
  );

  it("accepts the shortest and the longest length", () => {
    expect(nimSchema.safeParse("1".repeat(NIM_MIN_LENGTH)).success).toBe(true);
    expect(nimSchema.safeParse("1".repeat(NIM_MAX_LENGTH)).success).toBe(true);
    expect(nimSchema.safeParse("1".repeat(NIM_MAX_LENGTH + 1)).success).toBe(
      false,
    );
  });
});

describe("registerRequestSchema with a NIM", () => {
  const base = { name: "Sari", password: "rahasia-123" };

  it("accepts a NIM without an email", () => {
    const parsed = registerRequestSchema.parse({ ...base, nim: " 2021001 " });
    expect(parsed.nim).toBe("2021001");
    expect(parsed.email).toBeUndefined();
  });

  it("requires at least one of email or NIM", () => {
    expect(registerRequestSchema.safeParse(base).success).toBe(false);
  });

  it("rejects a bad NIM and points at the nim field", () => {
    const result = registerRequestSchema.safeParse({ ...base, nim: "12ab" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe("nim");
  });
});

describe("loginRequestSchema", () => {
  it("requires a non-empty password", () => {
    const result = loginRequestSchema.safeParse({
      identifier: "budi@contoh.com",
      password: "",
    });
    expect(result.success).toBe(false);
  });

  it("reads an identifier with @ as a lowercase email", () => {
    const parsed = loginRequestSchema.parse({
      identifier: "  Budi@Contoh.com ",
      password: "x",
    });
    expect(parsed).toMatchObject({
      kind: "email",
      identifier: "budi@contoh.com",
    });
  });

  it("reads any other identifier as a NIM", () => {
    const parsed = loginRequestSchema.parse({
      identifier: " 2021001 ",
      password: "x",
    });
    expect(parsed).toMatchObject({ kind: "nim", identifier: "2021001" });
  });

  it.each(["bukan-email@", "abc", "12"])("rejects identifier %j", (value) => {
    const result = loginRequestSchema.safeParse({
      identifier: value,
      password: "x",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe("identifier");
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
