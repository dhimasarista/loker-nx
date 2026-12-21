// pm2 process file for loker-web (web, API and PLC runtime in ONE process).
// Used by deploy/linux/deploy.sh; see docs/deploy-pm2.md.
//
// The app always runs from LOKER_ROOT/current/apps/web, a symlink that the
// deploy script moves to the new release only after that release built and
// passed its health check. PORT and HOSTNAME are read from shared/.env by
// `node --env-file-if-exists=.env` (3000 and 0.0.0.0 when they are not set).
//
// Run only ONE instance: SQLite plus a single PLC link do not share between
// processes, so never switch this to cluster mode.
const path = require("node:path");

// releases/<id>/deploy/pm2 -> four levels up is LOKER_ROOT.
const root = process.env.LOKER_ROOT || path.resolve(__dirname, "../../../..");

module.exports = {
  apps: [
    {
      name: process.env.APP_NAME || "loker-web",
      cwd: path.join(root, "current", "apps", "web"),
      script: "server.mjs",
      interpreter: "node",
      // LOKER_ENV_FILE is an absolute path on Windows (no symlinks there);
      // Linux uses the .env symlink inside the release.
      node_args: [
        "--env-file-if-exists=" + (process.env.LOKER_ENV_FILE || ".env"),
      ],
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      // Never give up: after a power cut or a crash loop the app must come
      // back by itself. Restarts back off from 100 ms up to 15 s (the delay
      // resets after the app stayed up for 30 s), so a crash loop cannot spin.
      // max_restarts is only a huge ceiling; without it pm2 marks the app
      // "errored" after 10 quick restarts and stops trying.
      max_restarts: 1000000,
      min_uptime: "20s",
      restart_delay: 3000,
      exponential_backoff_restart_delay: 100,
      // Next.js grows over weeks; restart before it hurts the other services.
      max_memory_restart: "700M",
      // server.mjs stops the PLC runtime on SIGTERM (5 s budget).
      kill_timeout: 10000,
      time: true,
      merge_logs: true,
      out_file: path.join(root, "logs", "out.log"),
      error_file: path.join(root, "logs", "error.log"),
      env: { NODE_ENV: "production" },
    },
  ],
};
