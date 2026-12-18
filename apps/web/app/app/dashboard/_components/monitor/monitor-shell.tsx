"use client";

import { Maximize, Moon, Sun, WifiOff } from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { STRONG_FOCUS } from "@/lib/focus-ring";
import { cn } from "@/lib/utils";
import { useLiveUpdates } from "../live-updates";
import { useFullscreen } from "./use-fullscreen";

/** Keeps "sisa 5 jam" and the gateway time current between SSE changes. */
const REFRESH_MS = 30_000;
const WALL_URL = "/app/dashboard?wall=1";
const NORMAL_URL = "/app/dashboard";

const noop = () => () => {};
function useMounted(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * Wall mode defaults to dark (lobby glare) only while the theme follows the
 * system. An explicit choice from the theme toggle is honoured as is.
 */
function useWallTheme(wall: boolean) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const followsSystem = !mounted || !theme || theme === "system";
  const dark = followsSystem || resolvedTheme === "dark";
  return {
    forceDark: wall && dark,
    dark,
    toggle: () => setTheme(dark ? "light" : "dark"),
  };
}

function OpenWallButton() {
  const router = useRouter();
  const { request } = useFullscreen();
  return (
    <Button
      type="button"
      className={STRONG_FOCUS}
      variant="outline"
      onClick={() => {
        request();
        router.push(WALL_URL);
      }}
    >
      <Maximize aria-hidden />
      Layar penuh
    </Button>
  );
}

function WallControls() {
  const router = useRouter();
  const { supported, active, request, exit } = useFullscreen();
  const theme = useWallTheme(true);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {supported && !active ? (
        <Button
          type="button"
          className={STRONG_FOCUS}
          variant="ghost"
          onClick={request}
        >
          <Maximize aria-hidden />
          Layar penuh
        </Button>
      ) : null}
      <Button
        type="button"
        className={STRONG_FOCUS}
        variant="ghost"
        onClick={theme.toggle}
      >
        {theme.dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
        {theme.dark ? "Tema terang" : "Tema gelap"}
      </Button>
      <Button
        type="button"
        className={STRONG_FOCUS}
        variant="outline"
        onClick={() => {
          exit();
          router.push(NORMAL_URL);
        }}
      >
        Tutup mode dinding
      </Button>
    </div>
  );
}

export function MonitorShell({
  wall,
  updated,
  children,
}: {
  wall: boolean;
  updated: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const live = useLiveUpdates({ refreshOnConnect: true });
  const theme = useWallTheme(wall);

  // Only while the stream is open: a refresh against a server that is down
  // can turn into a full page load and leave a browser error page on the
  // wall. When the stream comes back, its first snapshot refreshes anyway.
  const streaming = live === "open";
  useEffect(() => {
    if (!streaming) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [router, streaming]);

  return (
    <div
      data-wall-mode={wall ? "" : undefined}
      className={cn(
        "@container",
        wall &&
          "fixed inset-0 z-50 overflow-y-auto bg-background text-foreground",
        theme.forceDark && "dark",
      )}
    >
      <div
        className={cn(
          "flex flex-col",
          wall ? "min-h-full w-full gap-4 px-6 py-4 @4xl:h-full" : "gap-6",
        )}
      >
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <h1
              className={cn(
                "font-display font-semibold tracking-tight",
                wall ? "text-3xl" : "text-3xl sm:text-4xl",
              )}
            >
              Status loker
            </h1>
            <p className="text-muted-foreground tabular-nums">
              Diperbarui {updated}
            </p>
          </div>
          {wall ? <WallControls /> : <OpenWallButton />}
        </header>
        {live === "lost" ? (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl bg-foreground px-5 py-4 text-background"
          >
            <WifiOff aria-hidden className="mt-1 size-6 shrink-0" />
            <div>
              <p className="text-xl font-semibold">
                Koneksi terputus, data mungkin lama
              </p>
              <p>
                Data terakhir dari {updated}. Halaman ini menyambung lagi
                sendiri begitu server bisa dihubungi.
              </p>
            </div>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
