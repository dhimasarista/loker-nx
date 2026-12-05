// Dev loop without extra dependencies: build once, then `tsc -w` recompiles
// into dist/ while `node --watch` restarts the gateway on every new output.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";

const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
const node = process.execPath;
const build = ["-p", "tsconfig.build.json"];

const first = spawnSync(node, [tsc, ...build], { stdio: "inherit" });
if (first.status !== 0) process.exit(first.status ?? 1);

const children = [
  spawn(node, [tsc, ...build, "-w", "--preserveWatchOutput"], {
    stdio: "inherit",
  }),
  spawn(node, ["--env-file-if-exists=.env", "--watch", "dist/main.js"], {
    stdio: "inherit",
  }),
];

const stop = () => {
  for (const child of children) child.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children) {
  child.on("exit", (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
}
