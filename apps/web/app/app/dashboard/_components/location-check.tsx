"use client";

import { LocateFixed } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { reportLocationAction } from "@/lib/actions/presence-actions";

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

const GEO_ERRORS: Readonly<Record<number, string>> = {
  1: "Izin lokasi ditolak. Aktifkan izin lokasi untuk situs ini di pengaturan browser.",
  2: "Lokasi tidak terbaca. Pastikan GPS menyala.",
  3: "Pembacaan lokasi terlalu lama. Coba lagi.",
};

/** Asks the browser for the real position and lets the server judge it. */
export function LocationCheck() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  const check = () => {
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
  };

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <Button
        type="button"
        size="sm"
        onClick={check}
        disabled={phase.kind === "working"}
      >
        <LocateFixed />
        {phase.kind === "working" ? "Membaca lokasi..." : "Izinkan lokasi"}
      </Button>
      {phase.kind === "failed" ? (
        <p role="status" className="text-sm text-destructive">
          {phase.message}
        </p>
      ) : null}
    </div>
  );
}
