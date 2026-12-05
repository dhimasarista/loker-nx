# @loker/gateway

Node service between the database and the PLC. `apps/web` writes unlock
commands into SQLite; the gateway polls them, drives the doors through a
`LockerDriver` from `@loker/drivers`, records door events, and closes each
command. All SQL lives in `@loker/core`; the gateway only calls its functions.

The binding description is the Gateway section of
`docs/superpowers/specs/2026-12-05-runtime-contract.md`.

## Run

```sh
pnpm --filter @loker/gateway build
pnpm --filter @loker/gateway start   # node --env-file-if-exists=.env dist/main.js
pnpm --filter @loker/gateway dev     # tsc -w + node --watch, no extra deps
pnpm --filter @loker/gateway backup  # one backup now, then prune
```

Copy `.env.example` to `.env` and adjust. Without `.env` the gateway uses
`../../data/loker.db` (the repo's `data/loker.db` when started from
`apps/gateway`, which is what pnpm does) and the simulator.

`dev` (`scripts/dev.mjs`) builds once, then runs `tsc -w` and
`node --watch dist/main.js` side by side: saving a file in `src/` recompiles
and restarts the gateway. Ctrl+C stops both.

## Loop

Every `POLL_MS` (default 200 ms), one tick at a time (the next tick is
scheduled after the previous one ends, so ticks never overlap):

1. `recordHeartbeat`: web and kiosk show the gateway offline after 5 s of
   silence.
2. `driver.readState()` then `applyDoorStates`, which writes `door_open` /
   `door_closed` events for changes. If the read fails, `markPlcOffline`
   runs once per online to offline transition (doors become `unknown`, one
   `plc_offline` event). When the PLC answers again the door states are
   written again, producing fresh door events.
3. `takePendingCommands` (expired commands are closed, never sent), then for
   each command in order: `markCommandSent`, `driver.unlock`.
   - success: `finishCommand` done.
   - `io_error`: the outcome is unknown, so the gateway reads the state
     again. Door open means done, otherwise failed with `io_error`.
   - any other failure: failed with the driver code (`door_stuck`,
     `offline`, `unknown_locker`).

On start the gateway fails commands left in `sent` by a previous crash
(`failInterruptedCommands`) and reads the door states once (reconcile). A
failing tick is logged and the loop carries on.

The locker map (id, coil, door input) comes from the `lockers` table and is
re-read every 5 s. When it changes the driver is rebuilt; the simulator keeps
open doors of lockers that still exist. With no lockers the gateway only
writes heartbeats (PLC reported offline).

## Simulator mode (`DRIVER=simulated`)

`SimulatedDriver` in memory, one locker per row in `lockers`. An unlock opens
the door and, after `SIM_AUTO_CLOSE_MS` (default 5000, 0 = never), the
simulator shuts it again, so the demo shows open then closed.

## Modbus mode (`DRIVER=modbus`)

`ModbusDriver` over `modbus-serial`, Modbus TCP (`MODBUS_HOST`,
`MODBUS_PORT`) or RTU over RS485 (`MODBUS_SERIAL_PATH`, `MODBUS_BAUD`), slave
`MODBUS_UNIT_ID`. Every request settles within `MODBUS_TIMEOUT_MS` (plus a
small guard margin). After a failed request the connection is dropped and
reopened on a later poll, waiting 1 s, 2 s, 4 s ... up to 10 s between failed
connects, so unplugging and replugging the PLC recovers without a restart.

Register map assumption, until agreed with the PLC programmer:

- one coil per locker (`lockers.coil`): the gateway writes `true` to unlock.
  The PLC program owns the solenoid timer and resets the coil itself.
- one discrete input per door (`lockers.door_input`): `true` = open. All
  inputs are read in one FC02 request (span at most 2000 addresses).

## Backup

`backupTo` (SQLite `VACUUM INTO`, safe while web and gateway run) at 02:00
local time into `BACKUP_DIR/loker-YYYYMMDD-HHmm.db`, keeping the
`BACKUP_KEEP` newest files (default 14). The `backup` script runs one now.

## Logs

One line per entry, `ISO-time LEVEL message {json context}`; info on stdout,
warnings and errors on stderr.
