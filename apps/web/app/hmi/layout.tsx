import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "SIMAS Loker",
  robots: { index: false, follow: false },
};

/** Kiosk screen: no pinch zoom, dark browser chrome where there is any. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#151515",
};

/**
 * The public HMI lives outside /app: no rail, no session, no redirect. It
 * fills the viewport and never scrolls; the screens size themselves in
 * viewport units so 800x480 and 1024x600 both fit.
 */
export default function HmiLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 touch-manipulation overflow-hidden overscroll-none bg-hero text-hero-foreground select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]">
      {children}
    </div>
  );
}
