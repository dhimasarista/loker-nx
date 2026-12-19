import { z } from "zod";

const POLL_INTERVAL_MS = 250;
/** Request TTL is 10 s; give it a little more before giving up. */
const POLL_TIMEOUT_MS = 12_000;

const acceptedSchema = z.object({ id: z.string() });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });
const viewSchema = z.object({
  status: z.enum(["pending", "done", "failed", "expired"]),
  values: z.array(z.boolean()).nullable(),
  error: z.string().nullable(),
});

export type IoInput =
  | { readonly kind: "write_coil"; readonly address: number }
  | {
      readonly kind: "read_inputs";
      readonly address: number;
      readonly count: number;
    };

export type IoResult =
  | { readonly ok: true; readonly values: readonly boolean[] }
  | { readonly ok: false; readonly message: string };

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function messageOf(body: unknown, fallback: string): string {
  const parsed = errorSchema.safeParse(body);
  return parsed.success ? parsed.data.error.message : fallback;
}

async function poll(id: string): Promise<IoResult> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await wait(POLL_INTERVAL_MS);
    const response = await fetch(`/api/system/io/${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    const body = await readJson(response);
    if (!response.ok) {
      return {
        ok: false,
        message: messageOf(body, "Status could not be read"),
      };
    }
    const view = viewSchema.safeParse(body);
    if (!view.success) return { ok: false, message: "Status tidak terbaca" };
    if (view.data.status === "done") {
      return { ok: true, values: view.data.values ?? [] };
    }
    if (view.data.status === "failed") {
      return {
        ok: false,
        message: view.data.error ?? "PLC menolak perintah tanpa keterangan",
      };
    }
    if (view.data.status === "expired") {
      return { ok: false, message: "The PLC link did not pick up the request" };
    }
  }
  return { ok: false, message: "The PLC link did not respond" };
}

/** Queue a raw request, then poll until the PLC loop answers. */
export async function runIo(input: IoInput): Promise<IoResult> {
  try {
    const response = await fetch("/api/system/io", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = await readJson(response);
    if (!response.ok) {
      return { ok: false, message: messageOf(body, "Permintaan ditolak") };
    }
    const accepted = acceptedSchema.safeParse(body);
    if (!accepted.success) {
      return { ok: false, message: "Unrecognised response from the server" };
    }
    return await poll(accepted.data.id);
  } catch {
    return { ok: false, message: "Koneksi ke server terputus" };
  }
}
