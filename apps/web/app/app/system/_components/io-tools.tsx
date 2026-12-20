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

const WATCH_INTERVAL_MS = 1000;
/** The CMD/FB word map: six slots, 0..5. */
const SLOTS = 6;
const MAX_SLOT = SLOTS - 1;

function toInt(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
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

function ReadDoorsPanel({
  mapped,
  disabled,
  simulated,
}: {
  mapped: readonly MappedLocker[];
  disabled: boolean;
  simulated: boolean;
}) {
  const [startText, setStartText] = useState("0");
  const [countText, setCountText] = useState(String(SLOTS));
  const [watching, setWatching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const lockerAt = new Map(mapped.map((m) => [m.coil, m.id]));

  const start = toInt(startText, 0, MAX_SLOT);
  const count = toInt(countText, 1, SLOTS);
  const valid =
    start !== null && count !== null && start + count - 1 <= MAX_SLOT;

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
          Read door bits (Fb)
        </h3>
        <p className="text-sm text-muted-foreground">
          {simulated
            ? "Simulator: shows which simulated doors are open, per slot."
            : "Shows DOOR_OPEN per slot from the last Fb word read from the PLC. Turn on Watch, then open the doors one by one by hand. The slot that turns ON is that door."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-2">
          <Label htmlFor="io-read-start">Start slot</Label>
          <Input
            id="io-read-start"
            className="w-32"
            inputMode="numeric"
            value={startText}
            onChange={(e) => setStartText(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="io-read-count">Jumlah (maks {SLOTS})</Label>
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
          Slot 0 to {MAX_SLOT}, count 1 to {SLOTS}.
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
            each cell is the locker on that slot.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function RequestOpenPanel({
  mapped,
  disabled,
  simulated,
}: {
  mapped: readonly MappedLocker[];
  disabled: boolean;
  simulated: boolean;
}) {
  const [slotText, setSlotText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const slot = toInt(slotText, 0, MAX_SLOT);
  const locker = mapped.find((m) => m.coil === slot);
  // Only a slot with a locker can be requested.
  const blocked = slot === null || !locker;

  const send = async () => {
    if (slot === null) return;
    setBusy(true);
    const result = await runIo({ kind: "write_coil", address: slot });
    setBusy(false);
    setMessage(
      result.ok
        ? {
            ok: true,
            text: simulated
              ? `Permintaan buka slot ${slot} dikirim ke simulator.`
              : `OPEN_REQ slot ${slot} dikirim. PLC menjawab OPEN_ACK dalam 15 detik, lalu permintaan dihapus.`,
          }
        : { ok: false, text: result.message },
    );
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h3 className="font-display text-lg font-semibold">
          Request open (OPEN_REQ)
        </h3>
        <p className="text-sm text-muted-foreground">
          {simulated
            ? "Simulator: opens the simulated door of one slot, like the Open button."
            : "Sets OPEN_REQ of one slot in the Cmd word, like the Open button. The PLC pulses the solenoid, answers OPEN_ACK, and the request is cleared. Without an ack it is cleared after 15 seconds."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-2">
          <Label htmlFor="io-slot">Slot</Label>
          <Input
            id="io-slot"
            className="w-32"
            inputMode="numeric"
            value={slotText}
            onChange={(e) => setSlotText(e.target.value)}
          />
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" disabled={disabled || blocked || busy}>
              {busy ? "Sending..." : "Request open"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Request open for slot {slot}?</AlertDialogTitle>
              <AlertDialogDescription>
                {locker
                  ? `This slot belongs to locker ${locker.id}. Its door will open.`
                  : "This slot has no locker."}{" "}
                This action is recorded in the audit log.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void send()}>
                Send request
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
  simulated,
}: {
  mapped: readonly MappedLocker[];
  loopRunning: boolean;
  /** DRIVER=simulated: the tools act on the simulator, not a PLC. */
  simulated: boolean;
}) {
  return (
    <div className="space-y-4">
      {!loopRunning ? (
        <p className="rounded-xl border border-alert-ink/25 bg-alert px-4 py-3 text-sm text-alert-ink">
          The PLC link is not running. Check the web service log, then restart.
        </p>
      ) : null}
      <ReadDoorsPanel
        mapped={mapped}
        disabled={!loopRunning}
        simulated={simulated}
      />
      <RequestOpenPanel
        mapped={mapped}
        disabled={!loopRunning}
        simulated={simulated}
      />
    </div>
  );
}
