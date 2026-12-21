import { describe, expect, it, vi } from "vitest";
import { notifyChange, onChange } from "./index.js";

describe("change bus", () => {
  it("calls every listener until it is removed", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onChange(a);
    const offB = onChange(b);
    notifyChange();
    offA();
    notifyChange();
    offB();
    notifyChange();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it("a throwing listener does not stop the others or the caller", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ok = vi.fn();
    const offBad = onChange(() => {
      throw new Error("boom");
    });
    const offOk = onChange(ok);
    expect(() => notifyChange()).not.toThrow();
    expect(ok).toHaveBeenCalledTimes(1);
    offBad();
    offOk();
    spy.mockRestore();
  });
});
