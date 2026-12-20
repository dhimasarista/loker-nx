// Mock of the public HMI API for testing LokerHmi.exe without the web app.
// Run: node tests/mock-server.mjs [--port 3015] [--mode normal|full|empty|down]
// Scenarios by barcode:
//   LKGOODSTORE1  store -> assign the chosen locker (A03 when none is sent)
//   LKGOODTAKE01  retrieve -> opens A03
//   LKUNKNOWN001  404 "Barcode tidak dikenal"
//   LKTAKEN00001  409 conflict "Loker itu baru saja dipakai orang lain. Pilih loker lain."
//   LKSLOW000001  answers after 3 s (shows "Memeriksa...")
// Mode can be switched at runtime: GET /__mode?set=full (or normal, empty, down).
import { createServer } from "node:http";

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const port = Number(argValue("--port", "3015"));
let mode = argValue("--mode", "normal");

const NORMAL = [
  { id: "a01", label: "Loker A01", state: "used" },
  { id: "a02", label: "Loker A02", state: "available" },
  { id: "a03", label: "Loker A03", state: "available" },
  { id: "a04", label: "Loker A04", state: "disabled" },
  { id: "a05", label: "Loker A05", state: "available" },
  { id: "a06", label: "Loker A06", state: "used" },
];

const HELP = {
  title: "Butuh bantuan?",
  lines: [
    { label: "Petugas", value: "Pak Joko", large: false },
    { label: "Telepon", value: "0812 3456 7890", large: true },
    { label: "WhatsApp", value: "0813 9876 5432", large: true },
    { label: "Jam layanan", value: "Senin-Jumat 08.00-17.00", large: false },
  ],
};

function lockers() {
  if (mode === "empty") return [];
  if (mode === "full") {
    return NORMAL.map((l) =>
      l.state === "available" ? { ...l, state: "used" } : l,
    );
  }
  return NORMAL;
}

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function fail(res, status, code, message, hint = null, chooseAgain = false) {
  send(res, status, { ok: false, code, message, hint, chooseAgain });
}

function labelOf(id) {
  return NORMAL.find((l) => l.id === id)?.label ?? "Loker A03";
}

function scan(res, body) {
  const { code, intent, lockerId } = body ?? {};
  if (typeof code !== "string" || code.trim() === "") {
    return fail(res, 400, "validation_failed", "Barcode tidak terbaca");
  }
  if (intent !== "store" && intent !== "retrieve") {
    return fail(res, 400, "validation_failed", "Barcode tidak terbaca");
  }
  switch (code) {
    case "LKGOODSTORE1": {
      if (intent !== "store") {
        return fail(
          res,
          409,
          "conflict",
          "Kamu belum menyimpan barang. Pilih Simpan.",
        );
      }
      const id = lockerId ?? "a03";
      return send(res, 200, {
        ok: true,
        action: "assign",
        lockerId: id,
        lockerLabel: labelOf(id),
        firstName: "Budi",
        instruction: "Taruh barangmu, lalu tutup pintu.",
      });
    }
    case "LKGOODTAKE01":
      return send(res, 200, {
        ok: true,
        action: "retrieve",
        lockerId: "a03",
        lockerLabel: "Loker A03",
        firstName: "Sari",
        instruction: "Ambil barangmu, lalu tutup pintu.",
      });
    case "LKTAKEN00001":
      return fail(
        res,
        409,
        "conflict",
        "Loker itu baru saja dipakai orang lain. Pilih loker lain.",
        null,
        intent === "store",
      );
    case "LKSLOW000001":
      return setTimeout(
        () =>
          send(res, 200, {
            ok: true,
            action: intent === "store" ? "assign" : "retrieve",
            lockerId: lockerId ?? "a03",
            lockerLabel: labelOf(lockerId ?? "a03"),
            firstName: "Budi",
            instruction: "Taruh barangmu, lalu tutup pintu.",
          }),
        3000,
      );
    default:
      return fail(
        res,
        404,
        "not_found",
        "Barcode tidak dikenal",
        "Pakai barcode dari akun kamu. Kalau tetap gagal, tekan Bantuan.",
      );
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  console.log(`${new Date().toISOString()} ${req.method} ${url.pathname}`);
  if (url.pathname === "/__mode") {
    mode = url.searchParams.get("set") ?? mode;
    return send(res, 200, { mode });
  }
  if (mode === "down") {
    req.socket.destroy();
    return;
  }
  if (req.method === "GET" && url.pathname === "/api/hmi/lockers") {
    return send(res, 200, { lockers: lockers() });
  }
  if (req.method === "GET" && url.pathname === "/api/hmi/help") {
    return send(res, 200, HELP);
  }
  if (req.method === "POST" && url.pathname === "/api/hmi/scan") {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      let body = null;
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
      console.log(`  scan ${JSON.stringify(body)}`);
      scan(res, body);
    });
    return;
  }
  send(res, 404, { ok: false, code: "not_found", message: "Tidak ada" });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`HMI mock on http://127.0.0.1:${port} (mode ${mode})`);
});
