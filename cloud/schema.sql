CREATE TABLE IF NOT EXISTS sweep_floors (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  value TEXT NOT NULL,
  updated INTEGER NOT NULL
);
-- Keep a separate recovery copy of the previous day's last write when active.
CREATE TABLE IF NOT EXISTS sweep_previous (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  value TEXT NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sweep_rotate BEFORE UPDATE ON sweep_floors
WHEN OLD.updated / 86400 < NEW.updated / 86400
BEGIN
  INSERT INTO sweep_previous(id, version, value, updated)
  VALUES(OLD.id, OLD.version, OLD.value, OLD.updated)
  ON CONFLICT(id) DO UPDATE SET version=excluded.version, value=excluded.value, updated=excluded.updated;
END;
-- The last write of each of the 14 most recent active UTC days, for operator recovery.
CREATE TABLE IF NOT EXISTS sweep_history (
  id TEXT NOT NULL,
  day INTEGER NOT NULL,
  version TEXT NOT NULL,
  value TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (id, day)
);
CREATE TRIGGER IF NOT EXISTS sweep_history_rotate BEFORE UPDATE ON sweep_floors
WHEN OLD.updated / 86400 < NEW.updated / 86400
BEGIN
  INSERT OR REPLACE INTO sweep_history(id, day, version, value, updated)
  VALUES(OLD.id, OLD.updated / 86400, OLD.version, OLD.value, OLD.updated);
  DELETE FROM sweep_history WHERE id = OLD.id AND day NOT IN
    (SELECT day FROM sweep_history WHERE id = OLD.id ORDER BY day DESC LIMIT 14);
END;
-- Only for cleaning schedules. The next time, in Unix seconds, at which the Worker's cron
-- trigger should wake the Sweep server. The id is opaque and nothing else is readable.
CREATE TABLE IF NOT EXISTS sweep_wake (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);
