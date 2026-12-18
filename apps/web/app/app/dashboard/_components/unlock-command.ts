import {
  apiErrorSchema,
  commandStatusSchema,
  unlockResponseSchema,
  type CommandStatus,
} from "@loker/contracts";
import { z } from "zod";

const POLL_INTERVAL_MS = 500;
/** Command TTL is 15 s; give it a little more before giving up. */
const POLL_TIMEOUT_MS = 20_000;

const commandViewSchema = z.object({
  status: commandStatusSchema,
  error: z.string().nullable(),
});

export type UnlockOutcome =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly message: string };

const FINAL_MESSAGES: Readonly<Record<CommandStatus, UnlockOutcome | null>> = {
  pending: null,
  sent: null,
  done: { ok: true, message: "Pintu terbuka. Tutup kembali setelah selesai." },
  failed: { ok: false, message: "Pintu gagal dibuka. Coba lagi." },
  expired: {
    ok: false,
    message: "Perangkat tidak merespons. Coba lagi sebentar lagi.",
  },
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function errorMessage(body: unknown, fallback: string): string {
  const parsed = apiErrorSchema.safeParse(body);
  return parsed.success ? parsed.data.error.message : fallback;
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function pollCommand(commandId: string): Promise<UnlockOutcome> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await wait(POLL_INTERVAL_MS);
    const response = await fetch(
      `/api/commands/${encodeURIComponent(commandId)}`,
      { cache: "no-store" },
    );
    const body = await readJson(response);
    if (!response.ok) {
      return { ok: false, message: errorMessage(body, "Status tidak terbaca") };
    }
    const view = commandViewSchema.safeParse(body);
    if (!view.success) return { ok: false, message: "Status tidak terbaca" };
    const final = FINAL_MESSAGES[view.data.status];
    if (final) return final;
  }
  return FINAL_MESSAGES.expired as UnlockOutcome;
}

/** POST the unlock, then poll the command until it settles. */
export async function runUnlock(lockerId: string): Promise<UnlockOutcome> {
  try {
    const response = await fetch(
      `/api/lockers/${encodeURIComponent(lockerId)}/unlock`,
      { method: "POST" },
    );
    const body = await readJson(response);
    if (!response.ok) {
      return { ok: false, message: errorMessage(body, "Permintaan ditolak") };
    }
    const accepted = unlockResponseSchema.safeParse(body);
    if (!accepted.success) {
      return { ok: false, message: "Jawaban server tidak dikenali" };
    }
    return await pollCommand(accepted.data.commandId);
  } catch {
    return { ok: false, message: "Koneksi terputus. Periksa Wi-Fi kamu." };
  }
}
