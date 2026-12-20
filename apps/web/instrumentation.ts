/**
 * Runs once when the server process starts, in `next dev` and in
 * server.mjs alike. Only the Node.js runtime has SQLite, SMTP and the
 * S7 connection to the PLC, and nothing should start during `next build`.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startPlcRuntimeOnce, stopPlcRuntimeOnSignal } =
    await import("./lib/server/plc-runtime");
  stopPlcRuntimeOnSignal();
  void startPlcRuntimeOnce();
}
