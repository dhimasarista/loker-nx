/**
 * Runs once when the server process starts. Only the Node.js runtime has
 * SQLite and SMTP, and nothing should start during `next build`.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startGatewayWatch } = await import("./lib/server/gateway-watch");
  startGatewayWatch();
  const { startReminderWatch } = await import("./lib/server/reminder-watch");
  startReminderWatch();
}
