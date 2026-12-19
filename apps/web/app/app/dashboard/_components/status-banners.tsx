import { MapPin, QrCode, TriangleAlert, Wifi } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatTime } from "@/lib/labels";
import type { Check, PresenceStatus } from "@/lib/server/presence-policy";
import { LocationCheck } from "./location-check";

const TITLE: Readonly<Record<Check, string>> = {
  qr: "Pindai QR di layar kiosk untuk bisa membuka loker",
  network: "Sambungkan HP ke Wi-Fi lokasi untuk bisa membuka loker",
  gps: "Izinkan lokasi dan dekati loker untuk bisa membuka loker",
};

const ICON: Readonly<Record<Check, typeof QrCode>> = {
  qr: QrCode,
  network: Wifi,
  gps: MapPin,
};

/**
 * What the admin requires before a locker opens, and what is still missing.
 * Nothing shows when no check is switched on. The web stays usable either
 * way; only the Buka button waits.
 */
export function PresenceBanner({ access }: { access: PresenceStatus }) {
  if (access.required.length === 0) return null;
  if (access.ok) {
    const until = access.qrExpiresAt ?? access.geoExpiresAt;
    return (
      <Alert variant="ok">
        <MapPin />
        <AlertTitle>
          {until
            ? `Kamu terverifikasi di lokasi sampai ${formatTime(until)}`
            : "Kamu terverifikasi di lokasi"}
        </AlertTitle>
      </Alert>
    );
  }
  return (
    <div className="space-y-3">
      {access.missing.map((check) => {
        const Icon = ICON[check];
        return (
          <Alert key={check}>
            <Icon />
            <AlertTitle>{TITLE[check]}</AlertTitle>
            {check === "gps" ? (
              <AlertDescription>
                <LocationCheck />
              </AlertDescription>
            ) : null}
          </Alert>
        );
      })}
    </div>
  );
}

export function QrExpiredNotice() {
  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertTitle>QR sudah kedaluwarsa. Pindai ulang QR di kiosk.</AlertTitle>
    </Alert>
  );
}
