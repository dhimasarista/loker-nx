import { MapPin, QrCode, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatTime } from "@/lib/labels";
import { SimulateScanButton } from "./simulate-scan-button";

export function PresenceBanner({
  expiresAt,
  demoScan = false,
}: {
  expiresAt: string | null;
  /** Preview without a kiosk: offer a stand-in for scanning its QR. */
  demoScan?: boolean;
}) {
  if (expiresAt) {
    return (
      <Alert variant="ok">
        <MapPin />
        <AlertTitle>
          Kamu terverifikasi di lokasi sampai {formatTime(expiresAt)}
        </AlertTitle>
      </Alert>
    );
  }
  return (
    <Alert>
      <QrCode />
      <AlertTitle>Pindai QR di layar kiosk untuk bisa membuka loker</AlertTitle>
      {demoScan ? (
        <AlertDescription>
          <SimulateScanButton />
        </AlertDescription>
      ) : null}
    </Alert>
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
