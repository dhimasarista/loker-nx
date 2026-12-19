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
      setLocating("This browser has no GPS.");
      return;
    }
    setLocating("Reading location...");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLat(coords.latitude.toFixed(6));
        setLon(coords.longitude.toFixed(6));
        setLocating(
          `Filled from your current location (±${Math.round(coords.accuracy)} m).`,
        );
      },
      () =>
        setLocating(
          "Location could not be read. Allow location in the browser, and open this page over HTTPS.",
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
        title="Presence check"
        description="What must be true before the Open button works. Every enabled check has to pass; if one fails, the user can still use the web but cannot open a locker."
      />
      <form action={formAction}>
        <div className="grid gap-5 px-4 py-4 sm:px-5">
          <Toggle
            name="qr"
            label="Scan the kiosk QR"
            hint="The user scans the QR on the kiosk screen; valid for 10 minutes."
            checked={qr}
            onChange={setQr}
          />

          <div className="grid gap-3">
            <Toggle
              name="networkEnabled"
              label="Same network as the site"
              hint="The phone must be on the site Wi-Fi directly. Over the internet or a tunnel, Open is refused."
              checked={network}
              onChange={setNetwork}
            />
            <div hidden={!network} className="grid gap-2 pl-8">
              <Label htmlFor="presence-cidrs">Site network</Label>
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
                One per line, for example 192.168.1.0/24. Your address reads as{" "}
                <code>{yourIp}</code>.
                {suggested ? (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={() => setCidrs(suggested)}
                      className="font-medium underline underline-offset-2"
                    >
                      Use {suggested}
                    </button>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="grid gap-3">
            <Toggle
              name="gpsEnabled"
              label="Near the site (GPS)"
              hint="The phone position is compared with the site point. The phone reports it, so a fake-GPS app can fool this check."
              checked={gps}
              onChange={setGps}
            />
            <div hidden={!gps} className="grid gap-3 pl-8">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="presence-lat">Latitude</Label>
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
                  <Label htmlFor="presence-lon">Longitude</Label>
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
                  <Label htmlFor="presence-radius">Radius (meters)</Label>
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
                  Use my location now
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
            {pending ? "Saving..." : "Save"}
          </Button>
          <ActionMessage state={state} />
          {!qr && !network && !gps ? (
            <p className="text-xs text-muted-foreground">
              All checks are off: any user who holds a locker can open it from
              anywhere.
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
