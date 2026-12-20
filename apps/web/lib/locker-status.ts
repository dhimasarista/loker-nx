import type { AssignmentPhase } from "@loker/contracts";

export type PhaseText = {
  /** Short state for the chip. */
  readonly chip: string;
  /** What to do now, in plain words. */
  readonly message: string;
};

/** The user's locker in plain words, per step of the two-scan flow. */
export function phaseText(
  phase: AssignmentPhase,
  lockerLabel: string,
): PhaseText {
  switch (phase) {
    case "depositing":
      return {
        chip: "Pintu terbuka untuk menyimpan",
        message: "Taruh barangmu dan tutup pintu.",
      };
    case "stored":
      return {
        chip: "Tersimpan",
        message: `Barangmu tersimpan di ${lockerLabel}. Scan lagi untuk mengambil.`,
      };
    case "retrieving":
      return {
        chip: "Pintu terbuka untuk mengambil",
        message: "Ambil barangmu dan tutup pintu.",
      };
  }
}
