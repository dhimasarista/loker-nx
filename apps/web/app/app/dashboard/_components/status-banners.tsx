import { MapPin, QrCode, TriangleAlert } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { formatTime } from "@/lib/labels";

export function PresenceBanner({ expiresAt }: { expiresAt: string | null }) {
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
