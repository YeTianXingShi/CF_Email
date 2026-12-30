-- Initial schema for CF_Email (D1 / SQLite)

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL DEFAULT '',
  recipient TEXT NOT NULL,
  sender TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  text_body TEXT NOT NULL DEFAULT '',
  html_body TEXT NOT NULL DEFAULT '',
  otp_code TEXT,
  links_json TEXT NOT NULL DEFAULT '[]',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  is_read INTEGER NOT NULL DEFAULT 0,
  received_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_recipient_received
  ON messages (recipient, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_received_at
  ON messages (received_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_is_read
  ON messages (is_read, received_at DESC);

CREATE TABLE IF NOT EXISTS tg_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('allow', 'mute')),
  match_field TEXT NOT NULL CHECK (match_field IN ('recipient', 'sender', 'subject', 'body', 'any')),
  match_type TEXT NOT NULL CHECK (match_type IN ('exact', 'contains', 'suffix', 'regex')),
  pattern TEXT NOT NULL,
  template TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tg_rules_enabled_priority
  ON tg_rules (enabled, priority ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
