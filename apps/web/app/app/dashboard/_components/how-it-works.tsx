import { PanelHeader } from "@/components/app/panel";

const STEPS = [
  {
    title: "Simpan",
    text: "Di layar loker, pilih Simpan dan pilih loker yang kosong, lalu scan barcode kamu. Pintu terbuka. Taruh barangmu dan tutup pintu.",
  },
  {
    title: "Ambil",
    text: "Pilih Ambil di layar loker, lalu scan barcode yang sama. Pintu terbuka. Ambil barangmu dan tutup pintu. Loker kembali kosong.",
  },
] as const;

/** The two-scan flow in plain words. */
export function HowItWorks() {
  return (
    <section
      aria-labelledby="how-title"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="how-title"
        title="Cara pakai"
        description="Tidak ada batas waktu. Lokernya tetap milikmu sampai kamu mengambil barang."
      />
      <ol className="divide-y">
        {STEPS.map((step, i) => (
          <li key={step.title} className="flex gap-4 px-4 py-4 sm:px-5">
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary font-display font-semibold text-primary-foreground"
            >
              {i + 1}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{step.title}</span>
              <span className="block text-muted-foreground">{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
