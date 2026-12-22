import type { FakeS7Plc } from "./fake-s7-plc.js";

/** The six lockers of docs/plc/loker-plc.scl. */
export const LOCKERS = 6;

/** A TON timer as the CPU runs it: Q after IN stayed TRUE for PT. */
class Ton {
  private since: number | null = null;
  q = false;

  run(input: boolean, pt: number, now: number): void {
    if (!input) {
      this.since = null;
      this.q = false;
      return;
    }
    this.since ??= now;
    this.q = now - this.since >= pt;
  }
}

/** R_TRIG: Q is TRUE for the one scan in which CLK went from 0 to 1. */
class RTrig {
  private previous = false;
  q = false;

  run(clk: boolean): void {
    this.q = clk && !this.previous;
    this.previous = clk;
  }
}

/** FB_Locker: edge-started solenoid pulse, occupied latch, LED, door polarity. */
class FbLocker {
  private readonly storeEdge = new RTrig();
  private readonly takeEdge = new RTrig();
  private readonly pulse = new Ton();
  private pulsing = false;
  private occupiedLatch = false;
  solenoid = false;
  led = false;
  occupied = false;
  doorOpen = false;

  /** Returns true in the scan a solenoid pulse starts. */
  run(
    input: {
      store: boolean;
      take: boolean;
      doorSwitch: boolean;
      invertDoor: boolean;
      latchOnDoorOpen?: boolean;
    },
    pulseMs: number,
    now: number,
  ): boolean {
    let started = false;
    this.storeEdge.run(input.store);
    this.takeEdge.run(input.take);
    this.pulse.run(this.pulsing, pulseMs, now);
    if (this.pulsing) {
      if (this.pulse.q) this.pulsing = false;
    } else if (this.storeEdge.q) {
      this.pulsing = true;
      this.occupiedLatch = true;
      started = true;
    } else if (this.takeEdge.q) {
      this.pulsing = true;
      this.occupiedLatch = false;
      started = true;
    }
    this.doorOpen = input.doorSwitch !== input.invertDoor;
    // The real site program: any door opening latches occupied (and the LED).
    if (input.latchOnDoorOpen && this.doorOpen) this.occupiedLatch = true;
    this.solenoid = this.pulsing;
    this.occupied = this.occupiedLatch;
    this.led = this.occupiedLatch;
    this.doorOpen = input.doorSwitch !== input.invertDoor;
    return started;
  }
}

export type LockerPlcOptions = {
  readonly storeByte?: number;
  readonly takeByte?: number;
  readonly doorByte?: number;
  readonly occupiedByte?: number;
  /** Solenoid pulse (T#2s in the SCL). */
  readonly pulseMs?: number;
  readonly invertDoor?: boolean;
  /**
   * Level the door byte shows for an OPEN door. The real PLC (read 2026-12-22):
   * 0 = open, 1 = closed (the default). 1 gives the older assumption.
   */
  readonly doorOpenLevel?: 0 | 1;
  /** Model the real PLC: a door opening latches occupied until a take. */
  readonly latchOnDoorOpen?: boolean;
  readonly clock?: () => number;
};

/**
 * A JS port of OB1 + FB_LokerLogic in docs/plc/loker-plc.scl, scanning the
 * fake CPU's Merker memory: each scan reads %M10 and %M11, runs six
 * FB_Locker instances and writes %M20 and %M21. halt() stops scanning while
 * the CPU keeps answering S7, as a CPU in STOP does.
 */
export class LockerPlcProgram {
  readonly doorSwitch: boolean[] = Array<boolean>(LOCKERS).fill(false);
  /** Solenoid pulses started per locker slot. */
  readonly pulses: number[] = Array<number>(LOCKERS).fill(0);
  /** Store and take pulses started per locker slot. */
  readonly stores: number[] = Array<number>(LOCKERS).fill(0);
  readonly takes: number[] = Array<number>(LOCKERS).fill(0);
  private readonly lockers = Array.from(
    { length: LOCKERS },
    () => new FbLocker(),
  );
  private readonly storeByte: number;
  private readonly takeByte: number;
  private readonly doorByte: number;
  private readonly occupiedByte: number;
  private readonly pulseMs: number;
  private readonly invertDoor: boolean;
  private readonly doorOpenLevel: 0 | 1;
  private readonly latchOnDoorOpen: boolean;
  private readonly clock: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  scans = 0;

  constructor(
    private readonly cpu: FakeS7Plc,
    options: LockerPlcOptions = {},
  ) {
    this.storeByte = options.storeByte ?? 10;
    this.takeByte = options.takeByte ?? 11;
    this.doorByte = options.doorByte ?? 20;
    this.occupiedByte = options.occupiedByte ?? 21;
    this.pulseMs = options.pulseMs ?? 2000;
    // The confirmed polarity of the site: limit switch input 1 = door CLOSED.
    this.invertDoor = options.invertDoor ?? true;
    this.doorOpenLevel = options.doorOpenLevel ?? 0;
    this.latchOnDoorOpen = options.latchOnDoorOpen ?? false;
    this.clock = options.clock ?? Date.now;
  }

  solenoid(slot: number): boolean {
    return this.lockers[slot]!.solenoid;
  }

  led(slot: number): boolean {
    return this.lockers[slot]!.led;
  }

  occupied(slot: number): boolean {
    return this.lockers[slot]!.occupied;
  }

  /** One OB1 cycle. */
  scan(): void {
    const now = this.clock();
    const store = this.cpu.merkerByte(this.storeByte);
    const take = this.cpu.merkerByte(this.takeByte);
    let door = 0;
    let occupied = 0;
    this.lockers.forEach((locker, s) => {
      const storeBit = bit(store, s);
      const takeBit = bit(take, s);
      const started = locker.run(
        {
          store: storeBit,
          take: takeBit,
          doorSwitch: this.doorSwitch[s]!,
          invertDoor: this.invertDoor,
          latchOnDoorOpen: this.latchOnDoorOpen,
        },
        this.pulseMs,
        now,
      );
      if (started) {
        this.pulses[s]! += 1;
        if (storeBit) this.stores[s]! += 1;
        else this.takes[s]! += 1;
      }
      if (locker.doorOpen === (this.doorOpenLevel === 1)) door |= 1 << s;
      if (locker.occupied) occupied |= 1 << s;
    });
    // Whole bytes, like OB1's %M20.x := ... assignments in one scan.
    this.cpu.setMerkerByte(this.doorByte, door);
    this.cpu.setMerkerByte(this.occupiedByte, occupied);
    this.scans += 1;
  }

  /** Scans every `cycleMs` until halt(). */
  run(cycleMs = 10): void {
    if (this.timer) return;
    this.scan();
    this.timer = setInterval(() => this.scan(), cycleMs);
  }

  halt(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

function bit(byte: number, n: number): boolean {
  return ((byte >> n) & 1) === 1;
}
