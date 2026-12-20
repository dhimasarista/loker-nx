import type { HmiLockerCell } from "@loker/core";
import { describe, expect, it } from "vitest";
import type { HmiScanReply } from "@/lib/server/hmi-scan";
import {
  CHOOSE_IDLE_MS,
  RESULT_MS,
  SCAN_IDLE_MS,
  canSubmit,
  createHmiReducer,
  initialHmiState,
  instructionFor,
  preselect,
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

/** Always picks the last candidate, so tests can tell it from "first". */
const last = (max: number) => max - 1;
const first = () => 0;

function run(events: HmiEvent[], start = initialHmiState(LOCKERS), rnd = last) {
  const reducer = createHmiReducer(rnd);
  return events.reduce<HmiState>(reducer, start);
}

const ok: HmiScanReply = {
  ok: true,
  outcome: { action: "assign", firstName: "Budi", lockerLabel: "Loker A03" },
};
const taken: HmiScanReply = {
  ok: false,
  kind: "taken",
  message: "Loker itu baru saja dipakai orang lain. Pilih loker lain.",
  hint: null,
};
const unknown: HmiScanReply = {
  ok: false,
  kind: "error",
  message: "Barcode tidak dikenal",
  hint: "Pakai barcode dari akun kamu.",
};

describe("preselect", () => {
  it("picks among available lockers with the injected random", () => {
    expect(preselect(LOCKERS, null, first)).toBe("A02");
    expect(preselect(LOCKERS, null, last)).toBe("A03");
  });

  it("keeps a choice that is still available", () => {
    expect(preselect(LOCKERS, "A02", last)).toBe("A02");
  });

  it("re-picks when the choice is no longer available", () => {
    expect(preselect(LOCKERS, "A01", first)).toBe("A02");
  });

  it("returns null when nothing is available", () => {
    expect(preselect([cell("A01", "used")], null, first)).toBeNull();
  });

  it("clamps a random function that returns out of range", () => {
    expect(preselect(LOCKERS, null, () => 99)).toBe("A03");
    expect(preselect(LOCKERS, null, () => -5)).toBe("A02");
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

  it("Simpan goes to choose with one locker pre-selected", () => {
    const s = run([{ type: "store" }]);
    expect(s.screen).toEqual({
      name: "choose",
      selectedId: "A03",
      notice: null,
    });
    expect(s.seq).toBe(1);
  });

  it("Simpan with every locker taken shows choose without a selection", () => {
    const s = run([{ type: "store" }], initialHmiState([cell("A01", "used")]));
    expect(s.screen).toEqual({
      name: "choose",
      selectedId: null,
      notice: null,
    });
  });

  it("Ambil goes straight to the scan prompt without a locker", () => {
    const s = run([{ type: "retrieve" }]);
    expect(s.screen).toEqual({
      name: "scan",
      intent: "retrieve",
      lockerId: null,
      lockerLabel: null,
      pending: false,
    });
  });

  it("ignores choose-only and scan-only events", () => {
    const s0 = initialHmiState(LOCKERS);
    const s = run(
      [
        { type: "select", id: "A02" },
        { type: "confirm" },
        { type: "submit" },
        { type: "reply", reply: ok },
        { type: "cancel" },
      ],
      s0,
    );
    expect(s).toBe(s0);
  });
});

describe("choose", () => {
  it("tapping another available locker selects it", () => {
    const s = run([{ type: "store" }, { type: "select", id: "A02" }]);
    expect(s.screen).toMatchObject({ name: "choose", selectedId: "A02" });
  });

  it("tapping a used or disabled locker is ignored", () => {
    const before = run([{ type: "store" }]);
    const reducer = createHmiReducer(last);
    expect(reducer(before, { type: "select", id: "A01" })).toBe(before);
    expect(reducer(before, { type: "select", id: "A04" })).toBe(before);
    expect(reducer(before, { type: "select", id: "nope" })).toBe(before);
  });

  it("confirm opens the scan prompt for the chosen locker", () => {
    const s = run([
      { type: "store" },
      { type: "select", id: "A02" },
      { type: "confirm" },
    ]);
    expect(s.screen).toEqual({
      name: "scan",
      intent: "store",
      lockerId: "A02",
      lockerLabel: "Loker A02",
      pending: false,
    });
  });

  it("confirm without an available selection does nothing", () => {
    const before = run(
      [{ type: "store" }],
      initialHmiState([cell("A01", "used")]),
    );
    expect(createHmiReducer(last)(before, { type: "confirm" })).toBe(before);
  });

  it("a poll that takes the selected locker re-picks another one", () => {
    const s = run([
      { type: "store" },
      {
        type: "lockers",
        lockers: [cell("A01", "used"), cell("A02"), cell("A03", "used")],
      },
    ]);
    expect(s.screen).toMatchObject({ name: "choose", selectedId: "A02" });
  });

  it("a poll that frees a locker on the full screen pre-selects it", () => {
    const s = run(
      [{ type: "store" }, { type: "lockers", lockers: [cell("A01")] }],
      initialHmiState([cell("A01", "used")]),
    );
    expect(s.screen).toMatchObject({ name: "choose", selectedId: "A01" });
  });

  it("a poll that keeps the selection does not change the screen", () => {
    const before = run([{ type: "store" }]);
    const after = createHmiReducer(last)(before, {
      type: "lockers",
      lockers: LOCKERS,
    });
    expect(after.screen).toBe(before.screen);
    expect(after.seq).toBe(before.seq);
  });

  it("Batal returns home", () => {
    expect(run([{ type: "store" }, { type: "cancel" }]).screen).toEqual({
      name: "home",
    });
  });
});

describe("scan", () => {
  const storePrompt: HmiEvent[] = [{ type: "store" }, { type: "confirm" }];

  it("submit marks the request as running and blocks a second submit", () => {
    const s = run([...storePrompt, { type: "submit" }]);
    expect(s.screen).toMatchObject({ name: "scan", pending: true });
    expect(canSubmit(s)).toBe(false);
    expect(createHmiReducer(last)(s, { type: "submit" })).toBe(s);
  });

  it("Batal is ignored while the request runs", () => {
    const s = run([...storePrompt, { type: "submit" }]);
    expect(createHmiReducer(last)(s, { type: "cancel" })).toBe(s);
  });

  it("Batal returns home before a scan", () => {
    expect(run([...storePrompt, { type: "cancel" }]).screen.name).toBe("home");
  });

  it("a reply without a pending request is ignored", () => {
    const s = run(storePrompt);
    expect(createHmiReducer(last)(s, { type: "reply", reply: ok })).toBe(s);
  });

  it("success shows the result", () => {
    const s = run([
      ...storePrompt,
      { type: "submit" },
      { type: "reply", reply: ok },
    ]);
    expect(s.screen).toEqual({ name: "result", outcome: ok.outcome });
  });

  it("taken on Simpan goes back to choose with the message and a new pick", () => {
    const s = run([
      { type: "store" },
      { type: "select", id: "A03" },
      { type: "confirm" },
      { type: "submit" },
      { type: "reply", reply: taken },
    ]);
    expect(s.screen).toEqual({
      name: "choose",
      selectedId: "A02",
      notice: taken.message,
    });
    expect(s.lockers.find((l) => l.id === "A03")?.state).toBe("used");
  });

  it("taken with no other locker left shows the full screen", () => {
    const s = run(
      [
        { type: "store" },
        { type: "confirm" },
        { type: "submit" },
        { type: "reply", reply: taken },
      ],
      initialHmiState([cell("A01")]),
    );
    expect(s.screen).toMatchObject({ name: "choose", selectedId: null });
  });

  it("any other failure shows the error screen with its hint", () => {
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

  it("taken on Ambil is treated as a plain error", () => {
    const s = run([
      { type: "retrieve" },
      { type: "submit" },
      { type: "reply", reply: taken },
    ]);
    expect(s.screen.name).toBe("error");
  });
});

describe("timers", () => {
  it("each screen has its timeout", () => {
    expect(timeoutFor({ name: "choose", selectedId: null, notice: null })).toBe(
      CHOOSE_IDLE_MS,
    );
    const prompt = {
      name: "scan",
      intent: "retrieve",
      lockerId: null,
      lockerLabel: null,
    } as const;
    expect(timeoutFor({ ...prompt, pending: false })).toBe(SCAN_IDLE_MS);
    expect(timeoutFor({ ...prompt, pending: true })).toBeNull();
    expect(timeoutFor({ name: "result", outcome: ok.outcome })).toBe(RESULT_MS);
    expect(timeoutFor({ name: "error", message: "x", hint: null })).toBe(
      RESULT_MS,
    );
  });

  it("idle scan prompt returns home on its own timeout", () => {
    const s = run([{ type: "retrieve" }]);
    const after = createHmiReducer(last)(s, { type: "timeout", seq: s.seq });
    expect(after.screen.name).toBe("home");
  });

  it("a stale timer from an earlier screen is ignored", () => {
    const s = run([{ type: "store" }, { type: "confirm" }]);
    expect(createHmiReducer(last)(s, { type: "timeout", seq: s.seq - 1 })).toBe(
      s,
    );
  });

  it("the timer does not interrupt a running scan", () => {
    const s = run([{ type: "retrieve" }, { type: "submit" }]);
    expect(createHmiReducer(last)(s, { type: "timeout", seq: s.seq })).toBe(s);
  });

  it("result and error return home on their timeout", () => {
    for (const reply of [ok, unknown]) {
      const s = run([
        { type: "retrieve" },
        { type: "submit" },
        { type: "reply", reply },
      ]);
      const after = createHmiReducer(last)(s, { type: "timeout", seq: s.seq });
      expect(after.screen.name).toBe("home");
    }
  });

  it("home ignores timeouts", () => {
    const s = initialHmiState(LOCKERS);
    expect(createHmiReducer(last)(s, { type: "timeout", seq: 0 })).toBe(s);
  });
});

describe("help", () => {
  it("opens, closes, and auto-closes only with its current seq", () => {
    const opened = run([{ type: "help_open" }]);
    expect(opened.help).toBe(true);
    const reducer = createHmiReducer(last);
    expect(reducer(opened, { type: "help_open" })).toBe(opened);
    expect(reducer(opened, { type: "help_close" }).help).toBe(false);
    expect(
      reducer(opened, { type: "help_timeout", seq: opened.helpSeq - 1 }),
    ).toBe(opened);
    expect(
      reducer(opened, { type: "help_timeout", seq: opened.helpSeq }).help,
    ).toBe(false);
  });

  it("closing or timing out a closed overlay is a no-op", () => {
    const s = initialHmiState(LOCKERS);
    const reducer = createHmiReducer(last);
    expect(reducer(s, { type: "help_close" })).toBe(s);
    expect(reducer(s, { type: "help_timeout", seq: 0 })).toBe(s);
  });

  it("does not change the screen underneath", () => {
    const s = run([{ type: "retrieve" }, { type: "help_open" }]);
    expect(s.screen.name).toBe("scan");
  });
});

describe("connection", () => {
  it("a failed poll goes offline and the next good one recovers", () => {
    const off = run([{ type: "offline" }]);
    expect(off.online).toBe(false);
    expect(createHmiReducer(last)(off, { type: "offline" })).toBe(off);
    const back = createHmiReducer(last)(off, {
      type: "lockers",
      lockers: LOCKERS,
    });
    expect(back.online).toBe(true);
  });
});

describe("copy helpers", () => {
  it("shortLabel drops a leading Loker", () => {
    expect(shortLabel("Loker A03")).toBe("A03");
    expect(shortLabel("loker   B1")).toBe("B1");
    expect(shortLabel("A03")).toBe("A03");
    expect(shortLabel("Loker")).toBe("Loker");
  });

  it("instructionFor says what to do next", () => {
    expect(instructionFor("assign")).toBe("Taruh barangmu, lalu tutup pintu.");
    expect(instructionFor("reopen")).toBe("Taruh barangmu, lalu tutup pintu.");
    expect(instructionFor("retrieve")).toBe(
      "Ambil barangmu, lalu tutup pintu.",
    );
  });
});
