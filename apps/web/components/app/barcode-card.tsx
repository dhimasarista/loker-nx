import { PanelHeader } from "@/components/app/panel";
import { BarcodeSvg } from "./barcode-svg";
import { PrintButton } from "./print-button";

/**
 * The user's barcode on the status page and on Akun. `data-print-area`
 * marks what the print CSS keeps (globals.css), so Cetak prints only this.
 */
export function BarcodeCard({
  barcode,
  name,
}: {
  barcode: string;
  name: string;
}) {
  return (
    <section
      aria-labelledby="barcode-title"
      data-print-area
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="barcode-title"
        title="Barcode kamu"
        description="Scan di layar loker untuk menyimpan dan mengambil barang. Barcode ini tetap sama, simpan di HP atau cetak."
        actions={<PrintButton />}
      />
      <div className="px-4 py-5 sm:px-5">
        <figure className="rounded-lg border border-neutral-300 bg-white px-2 py-3 text-black">
          <BarcodeSvg value={barcode} />
          <figcaption className="mt-2 text-center">
            <span className="block font-mono text-xl font-semibold tracking-[0.2em]">
              {barcode}
            </span>
            <span className="mt-1 hidden text-sm print:block">{name}</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
