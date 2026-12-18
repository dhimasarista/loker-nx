import { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE as CORE_DEFAULT } from "@loker/core";
import { describe, expect, it } from "vitest";
import {
  buildTableHref,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  parseTableParams,
} from "./table-params";

describe("table params", () => {
  it("keeps the UI sizes inside the core cap and default", () => {
    expect(DEFAULT_PAGE_SIZE).toBe(CORE_DEFAULT);
    expect(Math.max(...PAGE_SIZES)).toBeLessThanOrEqual(MAX_PAGE_SIZE);
    expect(PAGE_SIZES).toContain(DEFAULT_PAGE_SIZE);
  });

  it("parses what the URL holds and turns junk into NaN", () => {
    const parsed = parseTableParams({
      q: "budi",
      page: "3",
      size: "abc",
      sort: "name",
      dir: "asc",
    });
    expect(parsed).toMatchObject({
      q: "budi",
      page: 3,
      sort: "name",
      dir: "asc",
    });
    expect(parsed.size).toBeNaN();
  });

  it("uses the first of repeated params and defaults when absent", () => {
    const parsed = parseTableParams({ q: ["a", "b"], page: "" });
    expect(parsed.q).toBe("a");
    expect(parsed.page).toBeNaN();
    expect(parseTableParams({}).q).toBe("");
  });

  it("builds short hrefs, dropping empty and default values", () => {
    const current = new URLSearchParams("tab=users&q=ab&page=4&size=25");
    expect(buildTableHref("/app/admin", current, { page: 5 })).toBe(
      "/app/admin?tab=users&q=ab&page=5&size=25",
    );
    expect(buildTableHref("/app/admin", current, { page: 1 })).toBe(
      "/app/admin?tab=users&q=ab&size=25",
    );
  });

  it("returns to page 1 when search, size or sort change", () => {
    const current = new URLSearchParams("tab=audit&q=ab&page=4");
    expect(buildTableHref("/x", current, { q: "cd" })).toBe(
      "/x?tab=audit&q=cd",
    );
    expect(buildTableHref("/x", current, { size: 10 })).toBe(
      "/x?tab=audit&q=ab",
    );
    expect(buildTableHref("/x", current, { q: undefined })).toBe(
      "/x?tab=audit",
    );
  });

  it("returns the bare path when nothing is left", () => {
    expect(buildTableHref("/x", new URLSearchParams("q=a"), { q: "" })).toBe(
      "/x",
    );
    expect(buildTableHref("/x", new URLSearchParams(""), {})).toBe("/x");
  });
});
