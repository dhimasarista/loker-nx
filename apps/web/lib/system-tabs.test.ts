import { describe, expect, it } from "vitest";
import { parseSystemTab } from "./system-tabs";

describe("parseSystemTab", () => {
  it("accepts a known tab, the first of a repeated one, and falls back", () => {
    expect(parseSystemTab("test")).toBe("test");
    expect(parseSystemTab(["help", "test"])).toBe("help");
    expect(parseSystemTab("nope")).toBe("connection");
    expect(parseSystemTab(undefined)).toBe("connection");
  });
});
