// Preloaded by measure-runtime.mjs (node --import): writes process.memoryUsage()
// to the file in MEASURE_HEAP_FILE every 2 s. Measurement only, never used in production.
import { writeFileSync } from "node:fs";

const file = process.env.MEASURE_HEAP_FILE;
if (file) {
  const dump = () => {
    try {
      writeFileSync(
        file,
        JSON.stringify({ at: Date.now(), ...process.memoryUsage() }),
      );
    } catch {
      // The measuring side may be gone; nothing to do.
    }
  };
  setInterval(dump, 2000).unref();
  dump();
}
