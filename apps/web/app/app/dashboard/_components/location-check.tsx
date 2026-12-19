"use client";

import { LocateFixed } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { reportLocationAction } from "@/lib/actions/presence-actions";

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

const GEO_ERRORS: Readonly<Record<number, string>> = {
  1: "Izin lokasi ditolak. Aktifkan izin lokasi untuk situs ini di pengaturan browser, lalu tekan Coba lagi.",
  2: "Lokasi tidak terbaca. Pastikan GPS menyala.",
  3: "Pembacaan lokasi terlalu lama. Coba lagi.",
};

const INSECURE =
  "Browser hanya memberi akses GPS di halaman HTTPS. Buka situs ini lewat alamat https://.";

/**
 * Asks the browser for the real position as soon as the page opens (that is
 * what raises the permission prompt) and lets the server judge it. The
 * button is the retry after a refusal or a weak signal.
 */
export function LocationCheck() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const asked = useRef(false);

  const check = useCallback(() => {
    if (!window.isSecureContext) {
      setPhase({ kind: "failed", message: INSECURE });
      return;
    }
    if (!("geolocation" in navigator)) {
      setPhase({ kind: "failed", message: "Browser ini tidak punya GPS." });
      return;
    }
    setPhase({ kind: "working" });
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const state = await reportLocationAction(
          coords.latitude,
          coords.longitude,
          coords.accuracy,
        );
        if (state.status === "ok") {
          setPhase({ kind: "idle" });
          router.refresh();
        } else {
          setPhase({
            kind: "failed",
            message: state.status === "error" ? state.message : "Gagal",
          });
        }
      },
      (error) =>
        setPhase({
          kind: "failed",
          message: GEO_ERRORS[error.code] ?? "Lokasi tidak terbaca.",
        }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }, [router]);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    check();
  }, [check]);

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <Button
        type="button"
        size="sm"
        onClick={check}
        disabled={phase.kind === "working"}
      >
        <LocateFixed />
        {phase.kind === "working"
          ? "Membaca lokasi..."
          : phase.kind === "failed"
            ? "Coba lagi"
            : "Izinkan lokasi"}
      </Button>
      {phase.kind === "failed" ? (
        <p role="status" className="text-sm text-destructive">
          {phase.message}
        </p>
      ) : null}
    </div>
  );
}
