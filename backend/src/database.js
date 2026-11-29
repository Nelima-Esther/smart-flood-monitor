import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const databaseDirectory = resolve(currentDirectory, "../database");
const databasePath = resolve(databaseDirectory, "floodwatch.db");

mkdirSync(databaseDirectory, { recursive: true });

const database = new Database(databasePath);

database.pragma("foreign_keys = ON");

database.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
  ON sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
  ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS weather_observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_name TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    rainfall_mm REAL,
    river_level_m REAL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_weather_location_time
    ON weather_observations (location_name, observed_at);

  CREATE TABLE IF NOT EXISTS risk_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_name TEXT NOT NULL,
    predicted_at TEXT NOT NULL,
    risk_level TEXT NOT NULL,
    probability REAL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_prediction_location_time
    ON risk_predictions (location_name, predicted_at);

  CREATE TABLE IF NOT EXISTS alert_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_name TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

    CREATE INDEX IF NOT EXISTS idx_alert_status_created
    ON alert_records (status, created_at);

  -- Stores users who have opted in to SMS notifications
  CREATE TABLE IF NOT EXISTS notification_subscribers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    phone_number TEXT NOT NULL,
    is_opted_in INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    subscribed_areas TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_notification_subscribers_status
    ON notification_subscribers (is_opted_in, is_active);

  -- Records SMS notification attempts
  CREATE TABLE IF NOT EXISTS notification_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    alert_id INTEGER NOT NULL,
    subscriber_id INTEGER NOT NULL,
    provider TEXT NOT NULL DEFAULT 'Africa''s Talking',
    provider_message_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    error_message TEXT,
    attempted_at TEXT,
    delivered_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (alert_id) REFERENCES alert_records(id) ON DELETE CASCADE,
    FOREIGN KEY (subscriber_id) REFERENCES notification_subscribers(id) ON DELETE CASCADE,
    UNIQUE(alert_id, subscriber_id)
  );

  CREATE INDEX IF NOT EXISTS idx_notification_logs_status
    ON notification_logs (status, created_at);
`);

// Additive migrations preserve existing accounts and monitoring records.
const userColumns = new Set(database.prepare("PRAGMA table_info(users)").all().map((column) => column.name));
if (!userColumns.has("status")) database.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
if (!userColumns.has("updated_at")) {
  // SQLite only permits constant defaults when adding a column to an existing table.
  database.exec("ALTER TABLE users ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
  database.exec("UPDATE users SET updated_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE updated_at = ''");
}
database.exec("UPDATE users SET role='community_member' WHERE role='user'");
const observationColumns = new Set(database.prepare("PRAGMA table_info(weather_observations)").all().map((column) => column.name));
for (const [name, definition] of [["temperature_c", "REAL"], ["humidity_percent", "REAL"], ["soil_moisture", "REAL"], ["river_discharge_m3s", "REAL"], ["source", "TEXT"]]) {
  if (!observationColumns.has(name)) database.exec(`ALTER TABLE weather_observations ADD COLUMN ${name} ${definition}`);
}
database.exec(`CREATE TABLE IF NOT EXISTS admin_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
); CREATE INDEX IF NOT EXISTS idx_admin_activity_created ON admin_activity(created_at);`);

export default database;
