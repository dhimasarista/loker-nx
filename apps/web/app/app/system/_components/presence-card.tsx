"use client";

import type { PresenceSettings } from "@loker/core";
import { LocateFixed } from "lucide-react";
import { useActionState, useState } from "react";
import { PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IDLE_STATE } from "@/lib/action-state";
import { savePresenceSettingsAction } from "@/lib/actions/presence-settings-actions";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";

const CHECKBOX = "size-5 shrink-0 accent-primary";

function Toggle({
  name,
  label,
  hint,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className={`${CHECKBOX} mt-0.5`}
      />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

/** Subnet of an IPv4 address as a /24, the usual size of a site Wi-Fi. */
function subnetOf(ip: string): string | null {
  const match = /^(\d+\.\d+\.\d+)\.\d+$/.exec(ip);
  return match ? `${match[1]}.0/24` : null;
}

/**
 * Which checks guard the Buka button. Every enabled check must pass; a user
 * who fails one still uses the web, only the unlock waits.
 */
export function PresenceCard({
  settings,
  yourIp,
}: {
  settings: PresenceSettings;
  yourIp: string;
}) {
  const [state, formAction, pending] = useActionState(
    savePresenceSettingsAction,
    IDLE_STATE,
  );
  const [qr, setQr] = useState(settings.qr);
  const [network, setNetwork] = useState(settings.network.enabled);
  const [gps, setGps] = useState(settings.gps.enabled);
  const [cidrs, setCidrs] = useState(settings.network.cidrs.join("\n"));
  const [lat, setLat] = useState(settings.gps.lat?.toString() ?? "");
  const [lon, setLon] = useState(settings.gps.lon?.toString() ?? "");
  const [locating, setLocating] = useState<string | null>(null);
  const suggested = subnetOf(yourIp);

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocating("Browser ini tidak punya GPS.");
      return;
    }
    setLocating("Membaca lokasi...");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLat(coords.latitude.toFixed(6));
        setLon(coords.longitude.toFixed(6));
        setLocating(
          `Terisi dari lokasimu sekarang (±${Math.round(coords.accuracy)} m).`,
        );
      },
      () =>
        setLocating(
          "Lokasi tidak terbaca. Izinkan lokasi di browser, dan buka halaman ini lewat HTTPS.",
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };

  return (
    <section
      aria-labelledby="system-presence"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="system-presence"
        title="Bukti kehadiran"
        description="Syarat sebelum tombol Buka bekerja. Semua yang dinyalakan harus terpenuhi; kalau tidak, user tetap bisa memakai web tapi tidak bisa membuka loker."
      />
      <form action={formAction}>
        <div className="grid gap-5 px-4 py-4 sm:px-5">
          <Toggle
            name="qr"
            label="Pindai QR di kiosk"
            hint="User memindai QR di layar kiosk; berlaku 10 menit."
            checked={qr}
            onChange={setQr}
          />

          <div className="grid gap-3">
            <Toggle
              name="networkEnabled"
              label="Satu jaringan dengan lokasi"
              hint="HP harus tersambung langsung ke Wi-Fi lokasi. Lewat internet atau tunnel, tombol Buka ditolak."
              checked={network}
              onChange={setNetwork}
            />
            <div hidden={!network} className="grid gap-2 pl-8">
              <Label htmlFor="presence-cidrs">Jaringan lokasi</Label>
              <textarea
                id="presence-cidrs"
                name="cidrs"
                rows={2}
                value={cidrs}
                onChange={(e) => setCidrs(e.target.value)}
                placeholder="192.168.1.0/24"
                className="min-h-16 w-full rounded-lg border border-input bg-card px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              />
              <p className="text-xs text-muted-foreground">
                Satu per baris, contoh 192.168.1.0/24. Alamatmu terbaca sebagai{" "}
                <code>{yourIp}</code>.
                {suggested ? (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={() => setCidrs(suggested)}
                      className="font-medium underline underline-offset-2"
                    >
                      Pakai {suggested}
                    </button>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="grid gap-3">
            <Toggle
              name="gpsEnabled"
              label="Dekat dengan lokasi (GPS)"
              hint="Posisi HP dibandingkan dengan titik lokasi. Posisi dikirim oleh HP, jadi aplikasi lokasi palsu bisa mengelabuinya."
              checked={gps}
              onChange={setGps}
            />
            <div hidden={!gps} className="grid gap-3 pl-8">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="presence-lat">Lintang</Label>
                  <Input
                    id="presence-lat"
                    name="lat"
                    inputMode="decimal"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    placeholder="1.123456"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="presence-lon">Bujur</Label>
                  <Input
                    id="presence-lon"
                    name="lon"
                    inputMode="decimal"
                    value={lon}
                    onChange={(e) => setLon(e.target.value)}
                    placeholder="104.123456"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="presence-radius">Radius (meter)</Label>
                  <Input
                    id="presence-radius"
                    name="radiusM"
                    type="number"
                    inputMode="numeric"
                    min={10}
                    max={5000}
                    defaultValue={settings.gps.radiusM}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={useMyLocation}
                >
                  <LocateFixed />
                  Pakai lokasiku sekarang
                </Button>
                {locating ? (
                  <span role="status" className="text-xs text-muted-foreground">
                    {locating}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t bg-inset px-4 py-3 sm:px-5">
          <Button type="submit" disabled={pending}>
            {pending ? "Menyimpan..." : "Simpan"}
          </Button>
          <ActionMessage state={state} />
          {!qr && !network && !gps ? (
            <p className="text-xs text-muted-foreground">
              Semua mati: user mana pun yang punya loker bisa membukanya dari
              mana saja.
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
