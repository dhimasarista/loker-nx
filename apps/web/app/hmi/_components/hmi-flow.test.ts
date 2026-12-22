import type { HmiLockerCell } from "@loker/core";
import { describe, expect, it } from "vitest";
import type { HmiScanReply } from "@/lib/server/hmi-scan";
import {
  RESULT_MS,
  SCAN_IDLE_MS,
  canSubmit,
  hasAvailableLocker,
  hmiReducer,
  initialHmiState,
  shortLabel,
  timeoutFor,
  type HmiEvent,
  type HmiState,
} from "./hmi-flow";

const cell = (
  id: string,
  state: HmiLockerCell["state"] = "available",
): HmiLockerCell => ({ id, label: `Loker ${id}`, state });

const LOCKERS: HmiLockerCell[] = [
  cell("A01", "used"),
  cell("A02"),
  cell("A03"),
  cell("A04", "disabled"),
];
const NONE_FREE: HmiLockerCell[] = [
  cell("A01", "used"),
  cell("A02", "disabled"),
];

function run(events: HmiEvent[], start = initialHmiState(LOCKERS)) {
  return events.reduce<HmiState>(hmiReducer, start);
}

const ok: HmiScanReply = {
  ok: true,
  outcome: {
    action: "assign",
    firstName: "Budi",
    lockerId: "A03",
    lockerLabel: "LOKER-03",
    instruction: "Taruh barangmu, lalu tutup pintu.",
  },
};
const unknown: HmiScanReply = {
  ok: false,
  code: "not_found",
  message: "Barcode tidak dikenal",
  hint: "Pakai barcode dari akun kamu.",
  chooseAgain: false,
};
const full: HmiScanReply = {
  ok: false,
  code: "conflict",
  message: "Semua loker sedang dipakai",
  hint: "Coba lagi nanti.",
  chooseAgain: false,
};
const offline: HmiScanReply = {
  ok: false,
  code: "internal",
  message: "Koneksi ke sistem terputus, mencoba lagi",
  hint: "Coba lagi sebentar lagi. Kalau masih gagal, tekan Bantuan.",
  chooseAgain: false,
};
/** An older server may still flag chooseAgain; the HMI treats it as an error. */
const taken: HmiScanReply = {
  ok: false,
  code: "conflict",
  message: "Loker itu baru saja dipakai orang lain.",
  hint: null,
  chooseAgain: true,
};

describe("hasAvailableLocker", () => {
  it("is true only when a cell is available", () => {
    expect(hasAvailableLocker(LOCKERS)).toBe(true);
    expect(hasAvailableLocker(NONE_FREE)).toBe(false);
    expect(hasAvailableLocker([])).toBe(false);
  });
});

describe("home", () => {
  it("starts on home, online, help closed", () => {
    const s = initialHmiState(LOCKERS);
    expect(s.screen).toEqual({ name: "home" });
    expect(s.online).toBe(true);
    expect(s.help).toBe(false);
    expect(timeoutFor(s.screen)).toBeNull();
  });

  it("Simpan goes straight to the scan prompt, no locker chosen", () => {
    const s = run([{ type: "store" }]);
    expect(s.screen).toEqual({ name: "scan", intent: "store", pending: false });
    expect(s.seq).toBe(1);
  });

  it("Simpan with no available locker shows the full screen", () => {
    const s = run([{ type: "store" }], initialHmiState(NONE_FREE));
    expect(s.screen).toEqual({ name: "full" });
    expect(canSubmit(s)).toBe(false);
  });

  it("Simpan uses the latest poll, not the initial cells", () => {
    const s = run([{ type: "lockers", lockers: NONE_FREE }, { type: "store" }]);
    expect(s.screen).toEqual({ name: "full" });
    const freed = run(
      [{ type: "lockers", lockers: [cell("A01")] }, { type: "store" }],
      initialHmiState(NONE_FREE),
    );
    expect(freed.screen).toMatchObject({ name: "scan", intent: "store" });
  });

  it("Ambil goes straight to the scan prompt", () => {
    const s = run([{ type: "retrieve" }]);
    expect(s.screen).toEqual({
      name: "scan",
      intent: "retrieve",
      pending: false,
    });
  });

  it("ignores scan-only events and cancel", () => {
    const s0 = initialHmiState(LOCKERS);
    const s = run(
      [{ type: "submit" }, { type: "reply", reply: ok }, { type: "cancel" }],
      s0,
    );
    expect(s).toBe(s0);
  });

  it("Simpan and Ambil are ignored away from home", () => {
    const s = run([{ type: "retrieve" }]);
    expect(hmiReducer(s, { type: "store" })).toBe(s);
    expect(hmiReducer(s, { type: "retrieve" })).toBe(s);
  });
});

describe("full", () => {
  it("Kembali returns home", () => {
    const s = run(
      [{ type: "store" }, { type: "cancel" }],
      initialHmiState(NONE_FREE),
    );
    expect(s.screen).toEqual({ name: "home" });
  });

  it("returns home on its own timeout", () => {
    const s = run([{ type: "store" }], initialHmiState(NONE_FREE));
    expect(timeoutFor(s.screen)).toBe(RESULT_MS);
    expect(hmiReducer(s, { type: "timeout", seq: s.seq }).screen.name).toBe(
      "home",
    );
  });

  it("a poll updates the cells but keeps the screen", () => {
    const s = run([{ type: "store" }], initialHmiState(NONE_FREE));
    const after = hmiReducer(s, { type: "lockers", lockers: LOCKERS });
    expect(after.screen).toBe(s.screen);
    expect(after.seq).toBe(s.seq);
    expect(after.lockers).toBe(LOCKERS);
  });
});

describe("scan", () => {
  const storePrompt: HmiEvent[] = [{ type: "store" }];

  it("submit marks the request as running and blocks a second submit", () => {
    const s = run([...storePrompt, { type: "submit" }]);
    expect(s.screen).toEqual({ name: "scan", intent: "store", pending: true });
    expect(canSubmit(s)).toBe(false);
    expect(hmiReducer(s, { type: "submit" })).toBe(s);
  });

  it("Batal is ignored while the request runs", () => {
    const s = run([...storePrompt, { type: "submit" }]);
    expect(hmiReducer(s, { type: "cancel" })).toBe(s);
  });

  it("Batal returns home before a scan", () => {
    expect(run([...storePrompt, { type: "cancel" }]).screen.name).toBe("home");
  });

  it("a reply without a pending request is ignored", () => {
    const s = run(storePrompt);
    expect(hmiReducer(s, { type: "reply", reply: ok })).toBe(s);
  });

  it("Simpan success shows the server's locker on the result", () => {
    const s = run([
      ...storePrompt,
      { type: "submit" },
      { type: "reply", reply: ok },
    ]);
    expect(s.screen).toEqual({ name: "result", outcome: ok.outcome });
  });

  it("Ambil success shows the result", () => {
    const back: HmiScanReply = {
      ok: true,
      outcome: { ...ok.outcome, action: "retrieve" },
    };
    const s = run([
      { type: "retrieve" },
      { type: "submit" },
      { type: "reply", reply: back },
    ]);
    expect(s.screen).toEqual({ name: "result", outcome: back.outcome });
  });

  it.each([
    ["unknown barcode", unknown],
    ["no connection", offline],
    ["full at scan time", full],
    ["a chooseAgain flag", taken],
  ])("%s on Simpan shows the error screen with its hint", (_, reply) => {
    const s = run([
      ...storePrompt,
      { type: "submit" },
      { type: "reply", reply },
    ]);
    if (reply.ok) throw new Error("fixture must be a failure");
    expect(s.screen).toEqual({
      name: "error",
      message: reply.message,
      hint: reply.hint,
    });
  });

  it("unknown barcode on Ambil shows the error screen", () => {
    const s = run([
      { type: "retrieve" },
      { type: "submit" },
      { type: "reply", reply: unknown },
    ]);
    expect(s.screen).toEqual({
      name: "error",
      message: "Barcode tidak dikenal",
      hint: "Pakai barcode dari akun kamu.",
    });
  });

  it("Kembali on the error screen returns home", () => {
    const s = run([
      { type: "retrieve" },
      { type: "submit" },
      { type: "reply", reply: unknown },
      { type: "cancel" },
    ]);
    expect(s.screen.name).toBe("home");
  });
});

describe("timers", () => {
  it("each screen has its timeout", () => {
    expect(timeoutFor({ name: "home" })).toBeNull();
    expect(timeoutFor({ name: "full" })).toBe(RESULT_MS);
    const prompt = { name: "scan", intent: "store" } as const;
    expect(timeoutFor({ ...prompt, pending: false })).toBe(SCAN_IDLE_MS);
    expect(timeoutFor({ ...prompt, pending: true })).toBeNull();
    expect(timeoutFor({ name: "result", outcome: ok.outcome })).toBe(RESULT_MS);
    expect(timeoutFor({ name: "error", message: "x", hint: null })).toBe(
      RESULT_MS,
    );
  });

  it("idle scan prompt returns home on its own timeout", () => {
    for (const type of ["store", "retrieve"] as const) {
      const s = run([{ type }]);
      expect(hmiReducer(s, { type: "timeout", seq: s.seq }).screen.name).toBe(
        "home",
      );
    }
  });

  it("a stale timer from an earlier screen is ignored", () => {
    const s = run([{ type: "store" }]);
    expect(hmiReducer(s, { type: "timeout", seq: s.seq - 1 })).toBe(s);
  });

  it("the timer does not interrupt a running scan", () => {
    const s = run([{ type: "retrieve" }, { type: "submit" }]);
    expect(hmiReducer(s, { type: "timeout", seq: s.seq })).toBe(s);
  });

  it("result and error return home on their timeout", () => {
    for (const reply of [ok, unknown]) {
      const s = run([
        { type: "store" },
        { type: "submit" },
        { type: "reply", reply },
      ]);
      expect(hmiReducer(s, { type: "timeout", seq: s.seq }).screen.name).toBe(
        "home",
      );
    }
  });

  it("home ignores timeouts", () => {
    const s = initialHmiState(LOCKERS);
    expect(hmiReducer(s, { type: "timeout", seq: 0 })).toBe(s);
  });
});

describe("help", () => {
  it("opens, closes, and auto-closes only with its current seq", () => {
    const opened = run([{ type: "help_open" }]);
    expect(opened.help).toBe(true);
    expect(hmiReducer(opened, { type: "help_open" })).toBe(opened);
    expect(hmiReducer(opened, { type: "help_close" }).help).toBe(false);
    expect(
      hmiReducer(opened, { type: "help_timeout", seq: opened.helpSeq - 1 }),
    ).toBe(opened);
    expect(
      hmiReducer(opened, { type: "help_timeout", seq: opened.helpSeq }).help,
    ).toBe(false);
  });

  it("closing or timing out a closed overlay is a no-op", () => {
    const s = initialHmiState(LOCKERS);
    expect(hmiReducer(s, { type: "help_close" })).toBe(s);
    expect(hmiReducer(s, { type: "help_timeout", seq: 0 })).toBe(s);
  });

  it("does not change the screen underneath", () => {
    const s = run([{ type: "store" }, { type: "help_open" }]);
    expect(s.screen.name).toBe("scan");
  });
});

describe("connection", () => {
  it("a failed poll goes offline and the next good one recovers", () => {
    const off = run([{ type: "offline" }]);
    expect(off.online).toBe(false);
    expect(hmiReducer(off, { type: "offline" })).toBe(off);
    const back = hmiReducer(off, { type: "lockers", lockers: LOCKERS });
    expect(back.online).toBe(true);
  });

  it("going offline keeps the current screen", () => {
    const s = run([{ type: "store" }, { type: "offline" }]);
    expect(s.screen).toMatchObject({ name: "scan", intent: "store" });
  });
});

describe("copy helpers", () => {
  it("shortLabel drops a leading Loker", () => {
    expect(shortLabel("Loker A03")).toBe("A03");
    expect(shortLabel("loker   B1")).toBe("B1");
    expect(shortLabel("LOKER-03")).toBe("03");
    expect(shortLabel("Loker-12")).toBe("12");
    expect(shortLabel("A03")).toBe("A03");
    expect(shortLabel("Loker")).toBe("Loker");
  });
});

describe("door open warning", () => {
  const warned = (s: HmiState, labels = ["LOKER-03"]) =>
    hmiReducer(s, { type: "lockers", lockers: LOCKERS, doorWarning: labels });

  it("a poll with a warning locks the HMI and goes home", () => {
    const s = run([{ type: "store" }]);
    const w = warned(s);
    expect(w.doorWarning).toEqual(["LOKER-03"]);
    expect(w.screen.name).toBe("home");
    expect(canSubmit(w)).toBe(false);
  });

  it("starting Simpan, Ambil or Bantuan does nothing while it lasts", () => {
    const w = warned(initialHmiState(LOCKERS));
    for (const type of ["store", "retrieve", "help_open"] as const) {
      expect(hmiReducer(w, { type })).toBe(w);
    }
  });

  it("a scan in flight is dropped when the warning starts", () => {
    const scanning = run([{ type: "store" }, { type: "submit" }]);
    const w = warned(scanning);
    expect(w.screen.name).toBe("home");
    expect(hmiReducer(w, { type: "reply", reply: ok })).toBe(w);
  });

  it("clears when a poll has no warning, back to the normal home", () => {
    const cleared = hmiReducer(warned(initialHmiState(LOCKERS)), {
      type: "lockers",
      lockers: LOCKERS,
    });
    expect(cleared.doorWarning).toEqual([]);
    expect(cleared.screen.name).toBe("home");
    expect(hmiReducer(cleared, { type: "store" }).screen.name).toBe("scan");
  });

  it("closes an open Bantuan", () => {
    const helped = run([{ type: "help_open" }]);
    expect(warned(helped).help).toBe(false);
  });
});
