import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlcStatusView, type PlcStatusLayout } from "./plc-status";
import type { PlcIndicator } from "@/lib/plc-indicator";

function render(state: PlcIndicator, layout: PlcStatusLayout): string {
  return renderToStaticMarkup(createElement(PlcStatusView, { state, layout }));
}

describe("PlcStatusView", () => {
  it("is a polite live status named after the state", () => {
    const html = render("online", "row");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="PLC online"');
  });

  it("writes the state out on the expanded rail", () => {
    const html = render("offline", "row");
    expect(html).toContain("PLC<span> offline</span>");
    expect(html).not.toContain("sr-only");
  });

  it("shows only PLC on the collapsed rail and the phone header, the state stays for screen readers", () => {
    for (const layout of ["stack", "header"] as const) {
      const html = render("unknown", layout);
      expect(html).toContain('<span class="sr-only"> tidak diketahui</span>');
      expect(html).toContain('aria-label="PLC tidak diketahui"');
    }
  });

  it("uses the ok tone for online and the alert tone otherwise, solid with no pulse", () => {
    expect(render("online", "row")).toContain("bg-ok-cell");
    expect(render("offline", "stack")).toContain("bg-alert-cell");
    expect(render("unknown", "row")).toContain("bg-alert-cell");
    expect(render("online", "header")).toContain("bg-ok-solid");
    expect(render("offline", "header")).toContain("bg-alert-solid");
    for (const state of ["online", "offline", "unknown"] as const) {
      const html = render(state, "row");
      expect(html).not.toMatch(/animate-|shadow-/);
    }
  });
});
