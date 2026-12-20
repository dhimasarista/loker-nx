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

/** FB_Locker: open handshake, solenoid pulse, LED, door polarity. */
class FbLocker {
  private state = 0;
  private readonly pulse = new Ton();
  ack = false;
  doorOpen = false;
  solenoid = false;
  led = false;

  run(
    input: {
      req: boolean;
      inUse: boolean;
      linkOk: boolean;
      doorSwitch: boolean;
      invertDoor: boolean;
    },
    pulseMs: number,
    now: number,
  ): boolean {
    let started = false;
    this.pulse.run(this.state === 1, pulseMs, now);
    switch (this.state) {
      case 0:
        this.ack = false;
        if (input.req && input.linkOk) {
          this.state = 1;
          started = true;
        }
        break;
      case 1:
        if (this.pulse.q) this.state = 2;
        break;
      case 2:
        this.ack = true;
        if (!input.req) this.state = 0;
        break;
      default:
        this.state = 0;
    }
    this.solenoid = this.state === 1;
    this.led = input.inUse && input.linkOk;
    this.doorOpen = input.doorSwitch !== input.invertDoor;
    return started;
  }
}

export type LockerPlcOptions = {
  readonly cmdOffset?: number;
  readonly fbOffset?: number;
  /** Solenoid pulse (T#2s in the SCL). */
  readonly pulseMs?: number;
  /** SYS_HB watchdog (T#10s in the SCL). */
  readonly linkTimeoutMs?: number;
  /** PLC_HB half period (T#500ms in the SCL). */
  readonly hbHalfMs?: number;
  readonly invertDoor?: boolean;
  readonly clock?: () => number;
};

/**
 * A JS port of FB_LokerLogic in docs/plc/loker-plc.scl, scanning the fake
 * CPU's data block: each scan snapshots dbLoker.Cmd, runs the PLC_HB
 * generator, the SYS_HB watchdog and six FB_Locker instances, and writes
 * dbLoker.Fb. halt() stops scanning while the CPU keeps answering S7, as a
 * CPU in STOP does.
 */
export class LockerPlcProgram {
  readonly doorSwitch: boolean[] = Array<boolean>(LOCKERS).fill(false);
  readonly pulses: number[] = Array<number>(LOCKERS).fill(0);
  private readonly lockers = Array.from(
    { length: LOCKERS },
    () => new FbLocker(),
  );
  private readonly hbTimer = new Ton();
  private readonly linkTimer = new Ton();
  private readonly cmdOffset: number;
  private readonly fbOffset: number;
  private readonly pulseMs: number;
  private readonly linkTimeoutMs: number;
  private readonly hbHalfMs: number;
  private readonly invertDoor: boolean;
  private readonly clock: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private hb = false;
  private prevSysHb = false;
  private hbSeen = false;
  linkOk = false;
  scans = 0;

  constructor(
    private readonly cpu: FakeS7Plc,
    options: LockerPlcOptions = {},
  ) {
    this.cmdOffset = options.cmdOffset ?? 0;
    this.fbOffset = options.fbOffset ?? 2;
    this.pulseMs = options.pulseMs ?? 2000;
    this.linkTimeoutMs = options.linkTimeoutMs ?? 10_000;
    this.hbHalfMs = options.hbHalfMs ?? 500;
    this.invertDoor = options.invertDoor ?? false;
    this.clock = options.clock ?? Date.now;
  }

  solenoid(slot: number): boolean {
    return this.lockers[slot]!.solenoid;
  }

  led(slot: number): boolean {
    return this.lockers[slot]!.led;
  }

  /** One OB1 cycle. */
  scan(): void {
    const now = this.clock();
    const cmd = this.cpu.word(this.cmdOffset);
    // PLC_HB: TON(IN := NOT Q, PT := 500 ms) flips hb every half period.
    this.hbTimer.run(!this.hbTimer.q, this.hbHalfMs, now);
    if (this.hbTimer.q) this.hb = !this.hb;
    // SYS_HB watchdog: unchanged for 10 s = LinkOk FALSE.
    const sysHb = bit(cmd, 15);
    if (sysHb !== this.prevSysHb) this.hbSeen = true;
    this.linkTimer.run(sysHb === this.prevSysHb, this.linkTimeoutMs, now);
    this.prevSysHb = sysHb;
    this.linkOk = this.hbSeen && !this.linkTimer.q;

    let fb = 0;
    this.lockers.forEach((locker, s) => {
      const started = locker.run(
        {
          req: bit(cmd, 2 * s),
          inUse: bit(cmd, 2 * s + 1),
          linkOk: this.linkOk,
          doorSwitch: this.doorSwitch[s]!,
          invertDoor: this.invertDoor,
        },
        this.pulseMs,
        now,
      );
      if (started) this.pulses[s]! += 1;
      if (locker.ack) fb |= 1 << (2 * s);
      if (locker.doorOpen) fb |= 1 << (2 * s + 1);
    });
    if (this.hb) fb |= 1 << 15;
    this.cpu.setWord(this.fbOffset, fb);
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

function bit(word: number, n: number): boolean {
  return ((word >> n) & 1) === 1;
}
