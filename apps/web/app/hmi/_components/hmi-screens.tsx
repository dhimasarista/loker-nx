import type { HmiLockerCell } from "@loker/core";
import { TriangleAlert } from "lucide-react";
import type { HmiScanOutcome } from "@/lib/server/hmi-scan";
import { cn } from "@/lib/utils";
import { availableLockers, instructionFor, shortLabel } from "./hmi-flow";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  ChoiceCell,
  LockerCell,
  TEXT,
} from "./hmi-parts";

const SCREEN = "flex min-h-0 flex-1 flex-col gap-[3dvh]";

function columns(count: number, max: number): React.CSSProperties {
  const n = Math.max(1, Math.min(count, max));
  return { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` };
}

function BigChoice({
  title,
  sub,
  onPress,
}: {
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className={cn(
        BUTTON_PRIMARY,
        "h-full min-w-0 flex-col gap-[1.5dvh] rounded-2xl",
      )}
    >
      <span className={cn(TEXT.hero, "font-display font-extrabold")}>
        {title}
      </span>
      <span className={cn(TEXT.body, "font-medium")}>{sub}</span>
    </button>
  );
}

export function HomeScreen({
  lockers,
  onStore,
  onRetrieve,
}: {
  lockers: readonly HmiLockerCell[];
  onStore: () => void;
  onRetrieve: () => void;
}) {
  return (
    <div className={SCREEN}>
      <div className="grid min-h-0 flex-[1.45] grid-cols-2 gap-[3dvh]">
        <BigChoice title="Simpan" sub="Taruh barang" onPress={onStore} />
        <BigChoice title="Ambil" sub="Ambil barang" onPress={onRetrieve} />
      </div>
      <section aria-label="Status loker" className="grid min-h-0 flex-1">
        {lockers.length === 0 ? (
          <p className={cn(TEXT.body, "self-center text-hero-muted")}>
            Belum ada loker.
          </p>
        ) : (
          <div
            className="grid min-h-0 gap-[2dvh]"
            style={columns(lockers.length, 6)}
          >
            {lockers.map((locker) => (
              <LockerCell key={locker.id} locker={locker} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function ChooseScreen({
  lockers,
  selectedId,
  notice,
  onSelect,
  onConfirm,
  onCancel,
}: {
  lockers: readonly HmiLockerCell[];
  selectedId: string | null;
  notice: string | null;
  onSelect: (id: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const selected = lockers.find((l) => l.id === selectedId);
  if (availableLockers(lockers).length === 0 || !selected) {
    return (
      <div className={cn(SCREEN, "items-center justify-center text-center")}>
        <h1 className={cn(TEXT.headline, "font-display font-bold")}>
          Semua loker sedang dipakai
        </h1>
        <p className={cn(TEXT.body, "text-hero-muted")}>Coba lagi nanti.</p>
        <button
          type="button"
          onClick={onCancel}
          className={cn(BUTTON_SECONDARY, TEXT.body, "h-[max(56px,13dvh)]")}
        >
          Kembali
        </button>
      </div>
    );
  }
  return (
    <div className={SCREEN}>
      <div className="flex shrink-0 items-baseline justify-between gap-4">
        <h1 className={cn(TEXT.headline, "font-display font-bold")}>
          Pilih loker
        </h1>
        <p
          role={notice ? "alert" : undefined}
          className={cn(
            TEXT.small,
            "text-right",
            notice ? "font-semibold text-alert-cell" : "text-hero-muted",
          )}
        >
          {notice ?? "Satu sudah dipilihkan. Ketuk yang lain untuk ganti."}
        </p>
      </div>
      <div
        className="grid min-h-0 flex-1 auto-rows-fr gap-[2.5dvh] p-[1dvh]"
        style={columns(lockers.length, 3)}
      >
        {lockers.map((locker) => (
          <ChoiceCell
            key={locker.id}
            locker={locker}
            selected={locker.id === selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>
      <div className="flex h-[max(56px,13dvh)] shrink-0 gap-[3dvh]">
        <button
          type="button"
          onClick={onCancel}
          className={cn(BUTTON_SECONDARY, TEXT.body)}
        >
          Batal
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={cn(BUTTON_PRIMARY, TEXT.body, "flex-1")}
        >
          Lanjut dengan {shortLabel(selected.label)}
        </button>
      </div>
    </div>
  );
}

export function ScanScreen({
  intent,
  lockerLabel,
  pending,
  onCancel,
}: {
  intent: "store" | "retrieve";
  lockerLabel: string | null;
  pending: boolean;
  onCancel: () => void;
}) {
  return (
    <div className={cn(SCREEN, "flex-row items-stretch")}>
      {intent === "store" && lockerLabel ? (
        <div className="flex w-[38%] shrink-0 flex-col items-center justify-center gap-[1dvh] rounded-2xl bg-ok-cell text-cell-ink">
          <span className={cn(TEXT.body, "font-semibold")}>Loker pilihan</span>
          <span className="font-display text-[min(24dvh,15vw)] leading-none font-extrabold tracking-tight">
            {shortLabel(lockerLabel)}
          </span>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-[3dvh]">
        <h1 className={cn(TEXT.headline, "font-display font-bold")}>
          Scan barcode kamu
        </h1>
        <p role="status" className={cn(TEXT.body, "text-hero-muted")}>
          {pending
            ? "Memeriksa..."
            : intent === "store"
              ? "Dekatkan barcode ke pemindai. Loker akan terbuka."
              : "Dekatkan barcode ke pemindai. Loker kamu akan terbuka."}
        </p>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className={cn(
            BUTTON_SECONDARY,
            TEXT.body,
            "h-[max(56px,13dvh)] self-start",
          )}
        >
          Batal
        </button>
      </div>
    </div>
  );
}

export function ResultScreen({
  outcome,
  onDone,
}: {
  outcome: HmiScanOutcome;
  onDone: () => void;
}) {
  return (
    <div className={cn(SCREEN, "flex-row items-center")}>
      <div
        role="status"
        className="flex min-w-0 flex-1 flex-col justify-center gap-[2.5dvh]"
      >
        <p className={cn(TEXT.title, "font-medium")}>
          {outcome.firstName ? `Halo ${outcome.firstName}.` : "Halo."}
        </p>
        <p className={cn(TEXT.headline, "font-display font-bold")}>
          {instructionFor(outcome.action)}
        </p>
        <button
          type="button"
          onClick={onDone}
          className={cn(
            BUTTON_SECONDARY,
            TEXT.body,
            "h-[max(56px,13dvh)] self-start",
          )}
        >
          Selesai
        </button>
      </div>
      <div className="flex h-full w-[42%] shrink-0 flex-col items-center justify-center gap-[1dvh] rounded-2xl bg-ok-cell text-cell-ink">
        <span className={cn(TEXT.body, "font-semibold")}>Loker</span>
        <span className="font-display text-[min(30dvh,17vw)] leading-none font-extrabold tracking-tight">
          {shortLabel(outcome.lockerLabel)}
        </span>
      </div>
    </div>
  );
}

export function ErrorScreen({
  message,
  hint,
  onBack,
  onHelp,
}: {
  message: string;
  hint: string | null;
  onBack: () => void;
  onHelp: () => void;
}) {
  return (
    <div role="alert" className={cn(SCREEN, "justify-center")}>
      <TriangleAlert
        aria-hidden
        className="size-[max(48px,11dvh)] shrink-0 text-alert-cell"
      />
      <h1 className={cn(TEXT.headline, "font-display font-bold")}>{message}</h1>
      {hint ? <p className={cn(TEXT.body, "text-hero-muted")}>{hint}</p> : null}
      <div className="flex h-[max(56px,13dvh)] shrink-0 gap-[3dvh]">
        <button
          type="button"
          onClick={onBack}
          className={cn(BUTTON_PRIMARY, TEXT.body)}
        >
          Kembali
        </button>
        <button
          type="button"
          onClick={onHelp}
          className={cn(BUTTON_SECONDARY, TEXT.body)}
        >
          Bantuan
        </button>
      </div>
    </div>
  );
}
