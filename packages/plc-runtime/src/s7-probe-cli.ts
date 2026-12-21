// Read-only S7 check: `pnpm s7:probe -- --host 192.168.0.1`.
import { makeNodeS7Link, parseProbeArgs, runProbe } from "./s7-probe.js";

try {
  const options = parseProbeArgs(process.argv.slice(2));
  process.exitCode = await runProbe(options, makeNodeS7Link, (line) =>
    console.log(line),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
