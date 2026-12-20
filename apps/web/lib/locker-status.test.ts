import { ASSIGNMENT_PHASES } from "@loker/contracts";
import { describe, expect, it } from "vitest";
import { phaseText } from "./locker-status";

describe("phaseText", () => {
  it("tells the user what to do in each step", () => {
    expect(phaseText("depositing", "Loker A03").message).toBe(
      "Taruh barangmu dan tutup pintu.",
    );
    expect(phaseText("stored", "Loker A03").message).toBe(
      "Barangmu tersimpan di Loker A03. Scan lagi untuk mengambil.",
    );
    expect(phaseText("retrieving", "Loker A03").message).toBe(
      "Ambil barangmu dan tutup pintu.",
    );
  });

  it("has a chip for every phase", () => {
    for (const phase of ASSIGNMENT_PHASES) {
      expect(phaseText(phase, "Loker A01").chip.length).toBeGreaterThan(0);
    }
  });
});
