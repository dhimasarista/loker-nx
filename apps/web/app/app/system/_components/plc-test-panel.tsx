"use client";

import { CircleCheck, CircleX } from "lucide-react";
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
import { StatusChip } from "@/components/app/status-chip";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LOCKER_STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { runIo, type IoInput } from "./io-client";
import {
  LIVE_SLOTS,
  runAllTests,
  splitLive,
  summarize,
  type LiveReading,
  type LockerTestResult,
  type TestTarget,
} from "./plc-test-runner";

const LIVE_INTERVAL_MS = 1000;

type Message = { readonly ok: boolean; readonly text: string };

/** Door and lamp bits of the six slots, read every second while online. */
function useLiveReading(enabled: boolean) {
  const [reading, setReading] = useState<LiveReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const read = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const result = await runIo({
      kind: "read_live",
      address: 0,
      count: LIVE_SLOTS,
    });
    inFlight.current = false;
    const live = result.ok ? splitLive(result.values) : null;
    if (live) {
      setReading(live);
      setError(null);
    } else {
      setError(result.ok ? "Bacaan PLC tidak lengkap" : result.message);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(() => void read(), 0);
    const timer = setInterval(() => void read(), LIVE_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [enabled, read]);

  return { reading: enabled ? reading : null, error: enabled ? error : null };
}

function Bit({
  value,
  on,
  off,
}: {
  value: boolean | undefined;
  on: string;
  off: string;
}) {
  if (value === undefined) {
    return <span className="text-muted-foreground">-</span>;
  }
  return (
    <StatusChip tone={value ? "use" : "neutral"}>{value ? on : off}</StatusChip>
  );
}

function ConfirmButton({
  label,
  title,
  description,
  disabled,
  variant = "outline",
  onConfirm,
}: {
  label: string;
  title: string;
  description: string;
  disabled: boolean;
  variant?: "outline" | "default";
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant={variant} disabled={disabled}>
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Kirim</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function LockerRow({
  target,
  reading,
  disabled,
  message,
  onSend,
}: {
  target: TestTarget;
  reading: LiveReading | null;
  disabled: boolean;
  message: Message | undefined;
  onSend: (kind: "write_coil" | "pulse_take", text: string) => void;
}) {
  const name = target.label;
  return (
    <TableRow>
      <TableCell className="px-4 sm:px-5">
        <div className="font-medium">{name}</div>
        <div className="text-xs text-muted-foreground">
          {LOCKER_STATUS_LABEL[target.status]}
        </div>
      </TableCell>
      <TableCell>
        <Bit value={reading?.doors[target.slot]} on="Terbuka" off="Tertutup" />
      </TableCell>
      <TableCell>
        <Bit value={reading?.lamps[target.slot]} on="Menyala" off="Mati" />
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            label="Buka pintu"
            title={`Buka pintu ${name}?`}
            description="Pintu akan terbuka dan lampu ikut menyala. Data pemakaian loker tidak berubah. Tindakan ini dicatat."
            disabled={disabled}
            onConfirm={() => onSend("write_coil", "Pintu dibuka")}
          />
          <ConfirmButton
            label="Hidupkan lampu"
            title={`Hidupkan lampu ${name}?`}
            description="Perintahnya sama dengan buka pintu, jadi pintu ikut terbuka sebentar. Data pemakaian loker tidak berubah."
            disabled={disabled}
            onConfirm={() => onSend("write_coil", "Lampu dihidupkan")}
          />
          <ConfirmButton
            label="Matikan lampu"
            title={`Matikan lampu ${name}?`}
            description={
              target.status === "assigned"
                ? "Loker ini sedang dipakai, lampunya ikut mati. Pintu juga terbuka sebentar. Data pemakaian tidak berubah."
                : "Pintu ikut terbuka sebentar. Data pemakaian loker tidak berubah."
            }
            disabled={disabled}
            onConfirm={() => onSend("pulse_take", "Lampu dimatikan")}
          />
        </div>
        {message ? (
          <p
            role="status"
            className={cn(
              "mt-1.5 text-xs",
              message.ok ? "text-muted-foreground" : "text-destructive",
            )}
          >
            {message.text}
          </p>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

function ResultList({ results }: { results: readonly LockerTestResult[] }) {
  const sum = summarize(results);
  return (
    <div className="space-y-3">
      <p role="status" className="text-sm font-medium">
        {sum.passed} lulus, {sum.failed} gagal, {sum.skipped} dilewati.
      </p>
      <ul className="space-y-2">
        {results.map((r) => (
          <li key={r.lockerId} className="rounded-md border px-3 py-2">
            <div className="text-sm font-medium">{r.label}</div>
            {r.skipped !== null ? (
              <p className="text-sm text-muted-foreground">
                Dilewati: {r.skipped}
              </p>
            ) : (
              <ul className="mt-1 space-y-1">
                {r.checks.map((c) => (
                  <li key={c.name} className="flex items-center gap-2 text-sm">
                    {c.passed ? (
                      <CircleCheck className="h-4 w-4 text-ok-ink" />
                    ) : (
                      <CircleX className="h-4 w-4 text-destructive" />
                    )}
                    <span>{c.name}</span>
                    <span className="text-muted-foreground">
                      {c.passed ? "Lulus" : `Gagal: ${c.note}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function PlcTestPanel({
  targets,
  plcOnline,
  loopRunning,
}: {
  targets: readonly TestTarget[];
  plcOnline: boolean;
  loopRunning: boolean;
}) {
  const ready = plcOnline && loopRunning;
  const { reading, error } = useLiveReading(ready);
  const [messages, setMessages] = useState<Record<string, Message>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [results, setResults] = useState<readonly LockerTestResult[] | null>(
    null,
  );
  const disabled = !ready || running !== null;

  const send = async (
    target: TestTarget,
    kind: "write_coil" | "pulse_take",
    done: string,
  ) => {
    const input: IoInput = { kind, address: target.slot };
    const result = await runIo(input);
    const next: Message = result.ok
      ? { ok: true, text: `${done}.` }
      : { ok: false, text: result.message };
    setMessages((old) => ({ ...old, [target.id]: next }));
  };

  const runAll = async () => {
    setResults(null);
    setRunning("Mulai");
    const done = await runAllTests(
      { run: runIo, sleep, onProgress: setRunning },
      targets,
    );
    setRunning(null);
    setResults(done);
  };

  return (
    <div className="space-y-4">
      {!ready ? (
        <p
          role="status"
          className="rounded-xl border border-alert-ink/25 bg-alert px-4 py-3 text-sm text-alert-ink"
        >
          {loopRunning
            ? "PLC belum tersambung. Tombol uji aktif setelah tersambung."
            : "Koneksi PLC belum berjalan. Tombol uji aktif setelah berjalan."}
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <StatusChip tone="ok" icon={CircleCheck}>
            PLC tersambung
          </StatusChip>
          {error ? (
            <span role="alert" className="text-xs text-destructive">
              {error}
            </span>
          ) : null}
        </div>
      )}
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-4 sm:px-5">Loker</TableHead>
              <TableHead>Pintu</TableHead>
              <TableHead>Lampu</TableHead>
              <TableHead>Uji</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {targets.map((target) => (
              <LockerRow
                key={target.id}
                target={target}
                reading={reading}
                disabled={disabled}
                message={messages[target.id]}
                onSend={(kind, text) => void send(target, kind, text)}
              />
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <ConfirmButton
            label={running !== null ? "Menguji..." : "Uji semua"}
            title="Uji semua loker?"
            description="Tiap loker yang kosong dibuka, lampunya dicek, lalu dimatikan. Pintu terbuka sebentar. Loker yang sedang dipakai dilewati. Data pemakaian tidak berubah."
            disabled={disabled || targets.length === 0}
            variant="default"
            onConfirm={() => void runAll()}
          />
          {running !== null ? (
            <span role="status" className="text-sm text-muted-foreground">
              {running}
            </span>
          ) : null}
        </div>
        {results ? <ResultList results={results} /> : null}
      </div>
    </div>
  );
}
