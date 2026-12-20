"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { runIo } from "./io-client";

export type MappedLocker = {
  readonly id: string;
  readonly coil: number;
  readonly doorInput: number;
};

const MAX_REGISTER = 65535;
const MAX_READ = 64;
const WATCH_INTERVAL_MS = 1000;
/** Register map v2 (DRIVER=modbus-server): six slots, 0..5. */
const SLOTS = 6;

/**
 * Copy and limits per PLC mode. The Modbus client driver reads door inputs
 * with FC02 and pulses coils with FC05; the Modbus server works on the
 * register slots of CMD (HR0) and FB (HR1).
 */
type IoMode = {
  readonly registerMap: boolean;
  readonly maxAddress: number;
  readonly maxRead: number;
};

function ioMode(registerMap: boolean): IoMode {
  return registerMap
    ? { registerMap, maxAddress: SLOTS - 1, maxRead: SLOTS }
    : { registerMap, maxAddress: MAX_REGISTER, maxRead: MAX_READ };
}

function toInt(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/** Default read window: the mapped door inputs, capped at MAX_READ. */
function defaultWindow(mapped: readonly MappedLocker[], mode: IoMode) {
  if (mode.registerMap) return { start: 0, count: SLOTS };
  if (mapped.length === 0) return { start: 0, count: 16 };
  const inputs = mapped.map((m) => m.doorInput);
  const start = Math.min(...inputs);
  const count = Math.min(MAX_READ, Math.max(...inputs) - start + 1);
  return { start, count };
}

type Reading = {
  readonly start: number;
  readonly values: readonly boolean[];
  readonly at: Date;
};

function InputGrid({
  reading,
  lockerAt,
}: {
  reading: Reading;
  lockerAt: ReadonlyMap<number, string>;
}) {
  return (
    <ul className="grid grid-cols-4 gap-2 sm:grid-cols-8">
      {reading.values.map((on, i) => {
        const address = reading.start + i;
        const locker = lockerAt.get(address);
        return (
          <li
            key={address}
            className={cn(
              "rounded-md border px-2 py-1.5 text-center",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-muted/40",
            )}
          >
            <div className="font-mono text-xs">{address}</div>
            <div className="text-sm font-semibold">{on ? "ON" : "OFF"}</div>
            <div className="truncate text-[11px] opacity-80">
              {locker ?? "-"}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ReadInputsPanel({
  mapped,
  disabled,
  mode,
}: {
  mapped: readonly MappedLocker[];
  disabled: boolean;
  mode: IoMode;
}) {
  const initial = defaultWindow(mapped, mode);
  const [startText, setStartText] = useState(String(initial.start));
  const [countText, setCountText] = useState(String(initial.count));
  const [watching, setWatching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const lockerAt = new Map(
    mapped.map((m) => [mode.registerMap ? m.coil : m.doorInput, m.id]),
  );

  const start = toInt(startText, 0, mode.maxAddress);
  const count = toInt(countText, 1, mode.maxRead);
  const valid =
    start !== null && count !== null && start + count - 1 <= mode.maxAddress;

  const read = useCallback(async () => {
    if (!valid || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const result = await runIo({ kind: "read_inputs", address: start, count });
    inFlight.current = false;
    setBusy(false);
    if (result.ok) {
      setReading({ start, values: result.values, at: new Date() });
      setError(null);
    } else {
      setError(result.message);
    }
  }, [valid, start, count]);

  useEffect(() => {
    if (!watching) return;
    const first = setTimeout(() => void read(), 0);
    const timer = setInterval(() => void read(), WATCH_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [watching, read]);

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h3 className="font-display text-lg font-semibold">
          {mode.registerMap
            ? "Read door bits (FB, HR1)"
            : "Read door inputs (FC02)"}
        </h3>
        <p className="text-sm text-muted-foreground">
          {mode.registerMap
            ? "Shows DOOR_OPEN per slot from the last FB the PLC wrote. Turn on Watch, then open the doors one by one by hand. The slot that turns ON is that door."
            : "Turn on Watch, then open the doors one by one by hand. The address that turns ON is the input of that door."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-2">
          <Label htmlFor="io-read-start">
            {mode.registerMap ? "Start slot" : "Start address"}
          </Label>
          <Input
            id="io-read-start"
            className="w-32"
            inputMode="numeric"
            value={startText}
            onChange={(e) => setStartText(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="io-read-count">Jumlah (maks {mode.maxRead})</Label>
          <Input
            id="io-read-count"
            className="w-32"
            inputMode="numeric"
            value={countText}
            onChange={(e) => setCountText(e.target.value)}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void read()}
          disabled={disabled || !valid || busy || watching}
        >
          {busy && !watching ? "Reading..." : "Read once"}
        </Button>
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="io-watch"
            checked={watching}
            onCheckedChange={setWatching}
            disabled={disabled || !valid}
          />
          <Label htmlFor="io-watch">Watch every second</Label>
        </div>
      </div>
      {!valid ? (
        <p className="text-xs text-destructive">
          {mode.registerMap ? "Slot" : "Address"} 0 to {mode.maxAddress}, count
          1 to {mode.maxRead}.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {reading ? (
        <div className="space-y-2">
          <InputGrid reading={reading} lockerAt={lockerAt} />
          <p className="text-xs text-muted-foreground">
            Read at {reading.at.toLocaleTimeString("id-ID")}. The line under
            each cell is the locker mapped to that address.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PulseCoilPanel({
  mapped,
  disabled,
  mode,
}: {
  mapped: readonly MappedLocker[];
  disabled: boolean;
  mode: IoMode;
}) {
  const [addressText, setAddressText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const address = toInt(addressText, 0, mode.maxAddress);
  const locker = mapped.find((m) => m.coil === address);
  // On the register map only a slot with a locker can be requested.
  const blocked = address === null || (mode.registerMap && !locker);

  const pulse = async () => {
    if (address === null) return;
    setBusy(true);
    const result = await runIo({ kind: "write_coil", address });
    setBusy(false);
    setMessage(
      result.ok
        ? {
            ok: true,
            text: mode.registerMap
              ? `OPEN_REQ slot ${address} dikirim. PLC menjawab OPEN_ACK dalam 15 detik, lalu permintaan dihapus.`
              : `Coil ${address} dikirim ON.`,
          }
        : { ok: false, text: result.message },
    );
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h3 className="font-display text-lg font-semibold">
          {mode.registerMap ? "Request open (OPEN_REQ)" : "Pulse coil (FC05)"}
        </h3>
        <p className="text-sm text-muted-foreground">
          {mode.registerMap
            ? "Sets OPEN_REQ of one slot in CMD (HR0), like the Open button. The PLC pulses the solenoid, answers OPEN_ACK, and the request is cleared. Without an ack it is cleared after 15 seconds."
            : "Writes ON to one coil, like the Open button. The PLC program sets how long the solenoid stays active and returns the coil to OFF."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-2">
          <Label htmlFor="io-coil">
            {mode.registerMap ? "Slot" : "Coil address"}
          </Label>
          <Input
            id="io-coil"
            className="w-32"
            inputMode="numeric"
            value={addressText}
            onChange={(e) => setAddressText(e.target.value)}
          />
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" disabled={disabled || blocked || busy}>
              {busy ? "Sending..." : "Pulse"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {mode.registerMap
                  ? `Request open for slot ${address}?`
                  : `Pulse coil ${address}?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {locker
                  ? `This ${mode.registerMap ? "slot" : "coil"} is mapped to locker ${locker.id}. Its door will open.`
                  : "This coil is not mapped to a locker. If it is wired to a solenoid, the attached door will open."}{" "}
                This action is recorded in the audit log.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void pulse()}>
                {mode.registerMap ? "Send request" : "Send ON"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      {message ? (
        <p
          role="status"
          className={cn(
            "text-xs",
            message.ok ? "text-muted-foreground" : "text-destructive",
          )}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

export function IoTools({
  mapped,
  loopRunning,
  registerMap = false,
}: {
  mapped: readonly MappedLocker[];
  loopRunning: boolean;
  /** DRIVER=modbus-server: the tools work on register map v2 slots. */
  registerMap?: boolean;
}) {
  const mode = ioMode(registerMap);
  return (
    <div className="space-y-4">
      {!loopRunning ? (
        <p className="rounded-xl border border-alert-ink/25 bg-alert px-4 py-3 text-sm text-alert-ink">
          The PLC link is not running. Check the web service log, then restart.
        </p>
      ) : null}
      <ReadInputsPanel mapped={mapped} disabled={!loopRunning} mode={mode} />
      <PulseCoilPanel mapped={mapped} disabled={!loopRunning} mode={mode} />
    </div>
  );
}
