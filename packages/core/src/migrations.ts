/**
 * Append only. Index i upgrades user_version i to i + 1.
 * Timestamps are ISO strings with milliseconds (see contracts timestampSchema),
 * so string comparison is time order.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'admin')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions (user_id);

  CREATE TABLE lockers (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    coil INTEGER NOT NULL UNIQUE,
    door_input INTEGER NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('available', 'assigned', 'disabled')),
    door TEXT NOT NULL DEFAULT 'unknown' CHECK (door IN ('open', 'closed', 'unknown'))
  );

  CREATE TABLE assignments (
    id TEXT PRIMARY KEY,
    locker_id TEXT NOT NULL REFERENCES lockers (id),
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'released', 'expired'))
  );
  CREATE UNIQUE INDEX assignments_one_active_locker
    ON assignments (locker_id) WHERE status = 'active';
  CREATE UNIQUE INDEX assignments_one_active_user
    ON assignments (user_id) WHERE status = 'active';

  CREATE TABLE commands (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('unlock')),
    locker_id TEXT NOT NULL REFERENCES lockers (id),
    requested_by TEXT NOT NULL,
    status TEXT NOT NULL
      CHECK (status IN ('pending', 'sent', 'done', 'failed', 'expired')),
    error TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX commands_status ON commands (status, created_at);

  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    locker_id TEXT,
    kind TEXT NOT NULL
      CHECK (kind IN ('door_open', 'door_closed', 'fault', 'plc_offline')),
    payload TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    locker_id TEXT,
    result TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE rate_limits (
    key TEXT PRIMARY KEY,
    window_start TEXT NOT NULL,
    count INTEGER NOT NULL
  );

  CREATE TABLE gateway_status (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    seen_at TEXT NOT NULL,
    plc_online INTEGER NOT NULL
  );
  `,
  `
  ALTER TABLE gateway_status ADD COLUMN info TEXT;

  CREATE TABLE io_requests (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('write_coil', 'read_inputs')),
    address INTEGER NOT NULL,
    count INTEGER NOT NULL,
    requested_by TEXT NOT NULL,
    status TEXT NOT NULL
      CHECK (status IN ('pending', 'done', 'failed', 'expired')),
    result TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX io_requests_status ON io_requests (status, created_at);
  `,
  `
  CREATE TABLE password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX password_resets_user ON password_resets (user_id);
  `,
  `
  CREATE TABLE alert_state (
    key TEXT PRIMARY KEY,
    down_since TEXT NOT NULL,
    alerted_at TEXT
  );
  `,
  `
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN disabled_at TEXT;
  `,
  `
  ALTER TABLE assignments ADD COLUMN reminded_at TEXT;
  `,
  `
  CREATE TABLE plc_clients (
    ip TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    unit_id INTEGER,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    decided_by TEXT,
    decided_at TEXT,
    notified_at TEXT
  );
  CREATE INDEX plc_clients_status ON plc_clients (status, last_seen);
  `,
  `
  ALTER TABLE gateway_status RENAME TO plc_status;
  ALTER TABLE plc_status ADD COLUMN owner TEXT;
  DELETE FROM alert_state WHERE key = 'gateway';
  `,
  `
  CREATE TABLE plc_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  // Barcode scan flow (2026-12-19): every user gets a static barcode (filled
  // in by backfillBarcodes after migrating), and an assignment has a phase
  // instead of an end time. The table is rebuilt because ends_at is NOT NULL
  // and SQLite cannot drop it in place. Running rentals become 'stored': the
  // items are inside, the next scan opens the door to take them out. Rows
  // that already ended keep their end as released_at.
  `
  ALTER TABLE users ADD COLUMN barcode TEXT;
  CREATE UNIQUE INDEX users_barcode ON users (barcode);

  CREATE TABLE assignments_next (
    id TEXT PRIMARY KEY,
    locker_id TEXT NOT NULL REFERENCES lockers (id),
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    starts_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'released', 'expired')),
    phase TEXT CHECK (phase IN ('depositing', 'stored', 'retrieving')),
    released_at TEXT,
    CHECK (status <> 'active' OR phase IS NOT NULL)
  );
  INSERT INTO assignments_next
    (id, locker_id, user_id, starts_at, status, phase, released_at)
  SELECT id, locker_id, user_id, starts_at, status,
         CASE WHEN status = 'active' THEN 'stored' END,
         CASE WHEN status = 'active' THEN NULL ELSE ends_at END
  FROM assignments;
  DROP TABLE assignments;
  ALTER TABLE assignments_next RENAME TO assignments;
  CREATE UNIQUE INDEX assignments_one_active_locker
    ON assignments (locker_id) WHERE status = 'active';
  CREATE UNIQUE INDEX assignments_one_active_user
    ON assignments (user_id) WHERE status = 'active';
  `,
  // Locker labels (2026-12-21): the seeded "Loker A01" becomes "LOKER-01". Ids,
  // slots and every foreign key stay as they are. Only labels still equal to
  // the old default ("Loker A01" or "A01") are renamed, so a label an admin
  // typed is left alone.
  `
  UPDATE lockers
  SET label = 'LOKER-' || substr(id, 2)
  WHERE id GLOB 'A[0-9][0-9]'
    AND label IN (id, 'Loker ' || id)
    AND NOT EXISTS (
      SELECT 1 FROM lockers o
      WHERE o.id <> lockers.id AND o.label = 'LOKER-' || substr(lockers.id, 2)
    );
  `,
  // Command intent (2026-12-22): why a door is opened (store, take, open), so
  // the S7 driver picks its command bit from the app's intent and never from
  // the PLC's occupied bit. Rows that exist already keep working as "open".
  `
  ALTER TABLE commands ADD COLUMN intent TEXT NOT NULL DEFAULT 'open'
    CHECK (intent IN ('store', 'take', 'open'));
  `,
  // Last known door (2026-12-22): the door column goes 'unknown' while the
  // PLC is offline, so the last open/closed reading is kept apart. After an
  // outage the first stable state is compared with it: no false events, and
  // a close counts only for a real open -> closed change of the last known
  // state.
  `
  ALTER TABLE lockers ADD COLUMN last_door TEXT
    CHECK (last_door IN ('open', 'closed'));
  UPDATE lockers SET last_door = door WHERE door IN ('open', 'closed');
  `,
  // Test panel (2026-12-22): the Sistem page can also pulse the take bit of a
  // slot (pulse_take) and read the door and lamp bits together (read_live).
  // SQLite cannot change a CHECK, so the table is rebuilt; its rows are only
  // short-lived diagnostic requests.
  `
  CREATE TABLE io_requests_next (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL
      CHECK (kind IN ('write_coil', 'read_inputs', 'pulse_take', 'read_live')),
    address INTEGER NOT NULL,
    count INTEGER NOT NULL,
    requested_by TEXT NOT NULL,
    status TEXT NOT NULL
      CHECK (status IN ('pending', 'done', 'failed', 'expired')),
    result TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  INSERT INTO io_requests_next
    (id, kind, address, count, requested_by, status, result, error, created_at, expires_at, updated_at)
  SELECT id, kind, address, count, requested_by, status, result, error, created_at, expires_at, updated_at
  FROM io_requests;
  DROP TABLE io_requests;
  ALTER TABLE io_requests_next RENAME TO io_requests;
  CREATE INDEX io_requests_status ON io_requests (status, created_at);
  `,
  // Door polarity (2026-12-22): the real PLC reads bit 0 = door OPEN and
  // bit 1 = door CLOSED, the opposite of what loker-nx assumed until now. The
  // stored door and last_door were derived with the old assumption, so they
  // are the opposite of the physical state; they are flipped once so the first
  // reading with the corrected polarity matches them and writes no false
  // door_open / door_closed events. Past events and assignments stay as they
  // are. (With S7_DOOR_OPEN_LEVEL=1 the old reading is kept: expect one
  // round of door events then.)
  `
  UPDATE lockers SET
    door = CASE door WHEN 'open' THEN 'closed' WHEN 'closed' THEN 'open' ELSE door END,
    last_door = CASE last_door WHEN 'open' THEN 'closed' WHEN 'closed' THEN 'open' ELSE last_door END;
  `,
  // Door open warning (2026-12-22): since when a door is open and when it was
  // shut again. Empty on existing rows: a door seen open starts counting at
  // its first reading, never from before. No events are written for this.
  `
  ALTER TABLE lockers ADD COLUMN door_open_at TEXT;
  ALTER TABLE lockers ADD COLUMN door_closed_at TEXT;
  `,
  // NIM login (2026-12-23): an account has an email, a NIM, or both. Email
  // becomes nullable, which SQLite only allows by rebuilding the table; the
  // data, barcode index and every foreign key into users stay as they are
  // (migrate() switches foreign keys off for the rebuild and checks them
  // before commit). Old accounts keep their email and get a NULL nim.
  `
  CREATE TABLE users_next (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    nim TEXT,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'admin')),
    created_at TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    disabled_at TEXT,
    barcode TEXT,
    CHECK (email IS NOT NULL OR nim IS NOT NULL)
  );
  INSERT INTO users_next
    (id, email, nim, name, password_hash, role, created_at, must_change_password, disabled_at, barcode)
  SELECT id, email, NULL, name, password_hash, role, created_at, must_change_password, disabled_at, barcode
  FROM users;
  DROP TABLE users;
  ALTER TABLE users_next RENAME TO users;
  CREATE UNIQUE INDEX users_barcode ON users (barcode);
  CREATE UNIQUE INDEX users_nim ON users (nim);
  `,
];
