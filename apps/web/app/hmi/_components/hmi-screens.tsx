import type { HmiLockerCell } from "@loker/core";
import { TriangleAlert } from "lucide-react";
import type { HmiScanOutcome } from "@/lib/server/hmi-scan";
import { cn } from "@/lib/utils";
import { shortLabel } from "./hmi-flow";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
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

/** Simpan tapped while the last poll showed every locker in use. */
export function FullScreen({ onBack }: { onBack: () => void }) {
  return (
    <div
      role="alert"
      className={cn(SCREEN, "items-center justify-center text-center")}
    >
      <h1 className={cn(TEXT.headline, "font-display font-bold")}>
        Semua loker sedang dipakai
      </h1>
      <p className={cn(TEXT.body, "text-hero-muted")}>Coba lagi nanti.</p>
      <button
        type="button"
        onClick={onBack}
        className={cn(BUTTON_SECONDARY, TEXT.body, "h-[max(56px,13dvh)]")}
      >
        Kembali
      </button>
    </div>
  );
}

export function ScanScreen({
  intent,
  pending,
  onCancel,
}: {
  intent: "store" | "retrieve";
  pending: boolean;
  onCancel: () => void;
}) {
  return (
    <div className={cn(SCREEN, "justify-center")}>
      <h1 className={cn(TEXT.headline, "font-display font-bold")}>
        Scan barcode kamu
      </h1>
      {intent === "store" ? (
        <p className={cn(TEXT.body, "font-semibold")}>
          Loker dipilihkan otomatis.
        </p>
      ) : null}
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
          {outcome.instruction}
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

/** A door has stayed open: nothing else works until every door is shut. */
export function DoorWarningScreen({ labels }: { labels: readonly string[] }) {
  return (
    <div
      role="alert"
      className={cn(SCREEN, "items-center justify-center text-center")}
    >
      <TriangleAlert
        aria-hidden
        className="size-[max(56px,16dvh)] shrink-0 text-alert-cell"
      />
      <h1 className={cn(TEXT.headline, "font-display font-bold")}>
        Ada pintu yang belum tertutup, mohon ditutup
      </h1>
      <p className={cn(TEXT.hero, "font-display font-extrabold")}>
        {labels.join(", ")}
      </p>
    </div>
  );
}
