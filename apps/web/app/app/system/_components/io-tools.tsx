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

function toInt(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/** Default read window: the mapped door inputs, capped at MAX_READ. */
function defaultWindow(mapped: readonly MappedLocker[]) {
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
}: {
  mapped: readonly MappedLocker[];
  disabled: boolean;
}) {
  const initial = defaultWindow(mapped);
  const [startText, setStartText] = useState(String(initial.start));
  const [countText, setCountText] = useState(String(initial.count));
  const [watching, setWatching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const lockerAt = new Map(mapped.map((m) => [m.doorInput, m.id]));

  const start = toInt(startText, 0, MAX_REGISTER);
  const count = toInt(countText, 1, MAX_READ);
  const valid =
    start !== null && count !== null && start + count - 1 <= MAX_REGISTER;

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
          Baca input pintu (FC02)
        </h3>
        <p className="text-sm text-muted-foreground">
          Nyalakan Pantau, lalu buka pintu satu per satu dengan tangan. Alamat
          yang berubah jadi ON adalah input pintu itu.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-2">
          <Label htmlFor="io-read-start">Alamat awal</Label>
          <Input
            id="io-read-start"
            className="w-32"
            inputMode="numeric"
            value={startText}
            onChange={(e) => setStartText(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="io-read-count">Jumlah (maks {MAX_READ})</Label>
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
          {busy && !watching ? "Membaca..." : "Baca sekali"}
        </Button>
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="io-watch"
            checked={watching}
            onCheckedChange={setWatching}
            disabled={disabled || !valid}
          />
          <Label htmlFor="io-watch">Pantau tiap detik</Label>
        </div>
      </div>
      {!valid ? (
        <p className="text-xs text-destructive">
          Alamat 0 sampai {MAX_REGISTER}, jumlah 1 sampai {MAX_READ}.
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
            Dibaca {reading.at.toLocaleTimeString("id-ID")}. Baris bawah tiap
            kotak adalah loker yang dipetakan ke alamat itu.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PulseCoilPanel({
  mapped,
  disabled,
}: {
  mapped: readonly MappedLocker[];
  disabled: boolean;
}) {
  const [addressText, setAddressText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const address = toInt(addressText, 0, MAX_REGISTER);
  const locker = mapped.find((m) => m.coil === address);

  const pulse = async () => {
    if (address === null) return;
    setBusy(true);
    const result = await runIo({ kind: "write_coil", address });
    setBusy(false);
    setMessage(
      result.ok
        ? { ok: true, text: `Coil ${address} dikirim ON.` }
        : { ok: false, text: result.message },
    );
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h3 className="font-display text-lg font-semibold">
          Pulse coil (FC05)
        </h3>
        <p className="text-sm text-muted-foreground">
          Menulis ON ke satu coil, sama seperti tombol Buka. Program PLC yang
          mengatur lama solenoid aktif dan mengembalikan coil ke OFF.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-2">
          <Label htmlFor="io-coil">Alamat coil</Label>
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
            <Button
              type="button"
              disabled={disabled || address === null || busy}
            >
              {busy ? "Mengirim..." : "Pulse"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Pulse coil {address}?</AlertDialogTitle>
              <AlertDialogDescription>
                {locker
                  ? `Coil ini dipetakan ke loker ${locker.id}. Pintunya akan terbuka.`
                  : "Coil ini belum dipetakan ke loker. Kalau terhubung ke solenoid, pintu yang terpasang akan terbuka."}{" "}
                Tindakan ini dicatat di audit log.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void pulse()}>
                Kirim ON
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
  gatewayOnline,
}: {
  mapped: readonly MappedLocker[];
  gatewayOnline: boolean;
}) {
  return (
    <div className="space-y-4">
      {!gatewayOnline ? (
        <p className="rounded-xl border border-alert-ink/25 bg-alert px-4 py-3 text-sm text-alert-ink">
          Gateway offline. Alat uji butuh service loker-gateway berjalan.
        </p>
      ) : null}
      <ReadInputsPanel mapped={mapped} disabled={!gatewayOnline} />
      <PulseCoilPanel mapped={mapped} disabled={!gatewayOnline} />
    </div>
  );
}
