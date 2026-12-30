-- Rebuild tg_rules for prefix-based Telegram routing

DROP TABLE IF EXISTS tg_rules;

CREATE TABLE tg_rules (
  id TEXT PRIMARY KEY,
  prefix TEXT NOT NULL UNIQUE,
  chat_id TEXT NOT NULL,
  remark TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tg_rules_enabled
  ON tg_rules (enabled);

DELETE FROM settings WHERE key = 'tg_default_action';
