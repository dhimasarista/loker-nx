import { describe, expect, it } from "vitest";
import { parseAdminTab } from "./admin-tabs";

describe("parseAdminTab", () => {
  it("accepts the three tabs and falls back to lockers", () => {
    expect(parseAdminTab("users")).toBe("users");
    expect(parseAdminTab(["audit", "users"])).toBe("audit");
    expect(parseAdminTab("lockers")).toBe("lockers");
    expect(parseAdminTab("nope")).toBe("lockers");
    expect(parseAdminTab(undefined)).toBe("lockers");
  });
});
