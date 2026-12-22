// Mock of the public HMI API for testing LokerHmi.exe without the web app.
// Run: node tests/mock-server.mjs [--port 3015] [--mode normal|full|empty|down|doorwarn]
// The HMI never sends a locker: on store the server picks one (here always A03).
// Scenarios by barcode:
//   LKGOODSTORE1  store -> assigns A03
//   LKGOODTAKE01  retrieve -> opens A03
//   LKUNKNOWN001  404 "Barcode tidak dikenal"
//   LKSLOW000001  answers after 3 s (shows "Memeriksa...")
// In mode full a store scan answers 409 "Semua loker sedang dipakai".
// In mode doorwarn the lockers carry doorWarning ["LOKER-03"] and every scan
// answers 423 door_open, as the server does while a door stays open.
// Mode can be switched at runtime: GET /__mode?set=full (or normal, empty, down, doorwarn).
import { createServer } from "node:http";

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const port = Number(argValue("--port", "3015"));
let mode = argValue("--mode", "normal");

const NORMAL = [
  { id: "a01", label: "LOKER-01", state: "used" },
  { id: "a02", label: "LOKER-02", state: "available" },
  { id: "a03", label: "LOKER-03", state: "available" },
  { id: "a04", label: "LOKER-04", state: "disabled" },
  { id: "a05", label: "LOKER-05", state: "available" },
  { id: "a06", label: "LOKER-06", state: "used" },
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

function fail(res, status, code, message, hint = null) {
  send(res, status, { ok: false, code, message, hint });
}

const ASSIGNED = {
  ok: true,
  action: "assign",
  lockerId: "a03",
  lockerLabel: "LOKER-03",
  firstName: "Budi",
  instruction: "Taruh barangmu, lalu tutup pintu.",
};

const RETRIEVED = {
  ok: true,
  action: "retrieve",
  lockerId: "a03",
  lockerLabel: "LOKER-03",
  firstName: "Sari",
  instruction: "Ambil barangmu, lalu tutup pintu.",
};

function allFull(res) {
  return fail(
    res,
    409,
    "conflict",
    "Semua loker sedang dipakai",
    "Coba lagi nanti. Kalau perlu, tekan Bantuan.",
  );
}

function scan(res, body) {
  if (mode === "doorwarn") {
    return fail(
      res,
      423,
      "door_open",
      "Ada pintu yang belum tertutup, mohon tutup dulu",
    );
  }
  const { code, intent } = body ?? {};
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
      if (mode === "full") return allFull(res);
      return send(res, 200, ASSIGNED);
    }
    case "LKGOODTAKE01":
      return send(res, 200, RETRIEVED);
    case "LKSLOW000001":
      return setTimeout(
        () => send(res, 200, intent === "store" ? ASSIGNED : RETRIEVED),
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
    return send(res, 200, {
      lockers: lockers(),
      doorWarning: mode === "doorwarn" ? ["LOKER-03"] : [],
    });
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
