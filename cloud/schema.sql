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
