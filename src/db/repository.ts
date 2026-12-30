import type {
  AppSettings,
  MailAttachmentMeta,
  MailLink,
  MailMessage,
  MailSummary,
  MailboxSummary,
  RuleAction,
  RuleMatchField,
  RuleMatchType,
  TelegramRule,
} from "../types";

export const DEFAULT_TG_TEMPLATE = [
  "{{otp_block}}<b>📬 新邮件</b>",
  "<b>主题：</b>{{subject}}",
  "<b>收件人：</b>{{to}}",
  "<b>发件人：</b>{{from}}",
  "{{attachments_line}}",
  "{{web_link}}",
  "",
  "<b>正文</b>",
  "{{body}}",
].join("\n");

interface MessageRow {
  id: string;
  message_id: string;
  recipient: string;
  sender: string;
  sender_name: string;
  subject: string;
  text_body: string;
  html_body: string;
  otp_code: string | null;
  links_json: string;
  attachments_json: string;
  is_read: number;
  received_at: number;
  created_at: number;
}

interface RuleRow {
  id: string;
  name: string;
  action: RuleAction;
  match_field: RuleMatchField;
  match_type: RuleMatchType;
  pattern: string;
  template: string | null;
  priority: number;
  enabled: number;
  created_at: number;
  updated_at: number;
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapMessageRow(row: MessageRow): MailMessage {
  return {
    id: row.id,
    messageId: row.message_id,
    recipient: row.recipient,
    sender: row.sender,
    senderName: row.sender_name,
    subject: row.subject,
    textBody: row.text_body,
    htmlBody: row.html_body,
    otpCode: row.otp_code,
    links: parseJsonArray<MailLink>(row.links_json),
    attachments: parseJsonArray<MailAttachmentMeta>(row.attachments_json),
    isRead: row.is_read === 1,
    receivedAt: row.received_at,
    receivedAtIso: new Date(row.received_at).toISOString(),
  };
}

function mapSummaryRow(row: MessageRow): MailSummary {
  const attachments = parseJsonArray<MailAttachmentMeta>(row.attachments_json);
  const snippet = (row.text_body || "").replace(/\s+/g, " ").trim().slice(0, 140);
  return {
    id: row.id,
    recipient: row.recipient,
    sender: row.sender,
    senderName: row.sender_name,
    subject: row.subject,
    snippet,
    otpCode: row.otp_code,
    attachmentCount: attachments.length,
    isRead: row.is_read === 1,
    receivedAt: row.received_at,
    receivedAtIso: new Date(row.received_at).toISOString(),
  };
}

function mapRuleRow(row: RuleRow): TelegramRule {
  return {
    id: row.id,
    name: row.name,
    action: row.action,
    matchField: row.match_field,
    matchType: row.match_type,
    pattern: row.pattern,
    template: row.template,
    priority: row.priority,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function saveMessage(db: D1Database, msg: MailMessage): Promise<void> {
  await db
    .prepare(
      `INSERT INTO messages (
        id, message_id, recipient, sender, sender_name, subject,
        text_body, html_body, otp_code, links_json, attachments_json,
        is_read, received_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      msg.id,
      msg.messageId,
      msg.recipient,
      msg.sender,
      msg.senderName,
      msg.subject,
      msg.textBody,
      msg.htmlBody,
      msg.otpCode,
      JSON.stringify(msg.links),
      JSON.stringify(msg.attachments),
      msg.isRead ? 1 : 0,
      msg.receivedAt,
      msg.receivedAt
    )
    .run();
}

export interface ListMessagesParams {
  to?: string;
  from?: string;
  q?: string;
  unread?: boolean;
  hasCode?: boolean;
  since?: number;
  limit?: number;
  offset?: number;
}

export async function listMessages(
  db: D1Database,
  params: ListMessagesParams
): Promise<{ items: MailSummary[]; total: number }> {
  const conditions: string[] = [];
  const binds: unknown[] = [];

  if (params.to) {
    conditions.push("recipient = ?");
    binds.push(params.to.trim().toLowerCase());
  }
  if (params.from) {
    conditions.push("sender LIKE ?");
    binds.push(`%${params.from.trim().toLowerCase()}%`);
  }
  if (params.q) {
    const like = `%${params.q.trim()}%`;
    conditions.push("(subject LIKE ? OR text_body LIKE ? OR sender LIKE ? OR recipient LIKE ? OR otp_code LIKE ?)");
    binds.push(like, like, like, like, like);
  }
  if (params.unread === true) {
    conditions.push("is_read = 0");
  } else if (params.unread === false) {
    conditions.push("is_read = 1");
  }
  if (params.hasCode === true) {
    conditions.push("otp_code IS NOT NULL AND otp_code != ''");
  }
  if (typeof params.since === "number" && Number.isFinite(params.since) && params.since > 0) {
    conditions.push("received_at > ?");
    binds.push(params.since);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM messages ${where}`)
    .bind(...binds)
    .first<{ total: number }>();

  const rows = await db
    .prepare(
      `SELECT id, message_id, recipient, sender, sender_name, subject,
              text_body, '' AS html_body, otp_code, '[]' AS links_json,
              attachments_json, is_read, received_at, created_at
       FROM messages ${where}
       ORDER BY received_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit, offset)
    .all<MessageRow>();

  return {
    items: (rows.results || []).map(mapSummaryRow),
    total: Number(countRow?.total ?? 0),
  };
}

export async function findLatestMessageSince(
  db: D1Database,
  params: { to?: string; from?: string; hasCode?: boolean; since: number }
): Promise<MailMessage | null> {
  const conditions: string[] = ["received_at > ?"];
  const binds: unknown[] = [params.since];

  if (params.to) {
    conditions.push("recipient = ?");
    binds.push(params.to.trim().toLowerCase());
  }
  if (params.from) {
    conditions.push("sender LIKE ?");
    binds.push(`%${params.from.trim().toLowerCase()}%`);
  }
  if (params.hasCode) {
    conditions.push("otp_code IS NOT NULL AND otp_code != ''");
  }

  const row = await db
    .prepare(
      `SELECT * FROM messages
       WHERE ${conditions.join(" AND ")}
       ORDER BY received_at DESC
       LIMIT 1`
    )
    .bind(...binds)
    .first<MessageRow>();

  return row ? mapMessageRow(row) : null;
}

export async function getMessageById(db: D1Database, id: string): Promise<MailMessage | null> {
  const row = await db.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first<MessageRow>();
  return row ? mapMessageRow(row) : null;
}

export async function updateMessageRead(
  db: D1Database,
  id: string,
  isRead: boolean
): Promise<boolean> {
  const res = await db
    .prepare("UPDATE messages SET is_read = ? WHERE id = ?")
    .bind(isRead ? 1 : 0, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function deleteMessageById(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM messages WHERE id = ?").bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function deleteMessagesByRecipient(
  db: D1Database,
  recipient: string
): Promise<number> {
  const res = await db
    .prepare("DELETE FROM messages WHERE recipient = ?")
    .bind(recipient.trim().toLowerCase())
    .run();
  return res.meta?.changes ?? 0;
}

export async function deleteExpiredMessages(
  db: D1Database,
  retentionDays: number
): Promise<number> {
  const days = Math.max(1, Math.min(365, Math.floor(retentionDays)));
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const res = await db.prepare("DELETE FROM messages WHERE received_at < ?").bind(cutoff).run();
  return res.meta?.changes ?? 0;
}

export async function listMailboxes(db: D1Database): Promise<MailboxSummary[]> {
  const rows = await db
    .prepare(
      `SELECT
         m.recipient AS recipient,
         COUNT(*) AS total_count,
         SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END) AS unread_count,
         MAX(m.received_at) AS latest_at,
         (
           SELECT m2.subject FROM messages m2
           WHERE m2.recipient = m.recipient
           ORDER BY m2.received_at DESC
           LIMIT 1
         ) AS latest_subject
       FROM messages m
       GROUP BY m.recipient
       ORDER BY latest_at DESC
       LIMIT 200`
    )
    .all<{
      recipient: string;
      total_count: number;
      unread_count: number;
      latest_at: number;
      latest_subject: string | null;
    }>();

  return (rows.results || []).map((row) => ({
    recipient: row.recipient,
    totalCount: Number(row.total_count ?? 0),
    unreadCount: Number(row.unread_count ?? 0),
    latestAt: Number(row.latest_at ?? 0),
    latestAtIso: new Date(Number(row.latest_at ?? 0)).toISOString(),
    latestSubject: row.latest_subject || "",
  }));
}

export async function getSettings(
  db: D1Database,
  defaultRetentionDays = 7
): Promise<AppSettings> {
  const rows = await db.prepare("SELECT key, value FROM settings").all<{
    key: string;
    value: string;
  }>();

  const map = new Map<string, string>();
  for (const row of rows.results || []) {
    map.set(row.key, row.value);
  }

  const parsedDays = Number.parseInt(map.get("retention_days") || "", 10);
  return {
    tgEnabled: map.get("tg_enabled") !== "false",
    tgDefaultAction: map.get("tg_default_action") === "mute" ? "mute" : "allow",
    tgTemplate: map.get("tg_template") || DEFAULT_TG_TEMPLATE,
    retentionDays:
      Number.isFinite(parsedDays) && parsedDays >= 1 && parsedDays <= 365
        ? parsedDays
        : defaultRetentionDays,
  };
}

export async function updateSettings(
  db: D1Database,
  patch: Partial<AppSettings>,
  defaultRetentionDays = 7
): Promise<AppSettings> {
  const now = Date.now();
  const entries: Array<[string, string]> = [];

  if (typeof patch.tgEnabled === "boolean") {
    entries.push(["tg_enabled", patch.tgEnabled ? "true" : "false"]);
  }
  if (patch.tgDefaultAction === "allow" || patch.tgDefaultAction === "mute") {
    entries.push(["tg_default_action", patch.tgDefaultAction]);
  }
  if (typeof patch.tgTemplate === "string") {
    entries.push(["tg_template", patch.tgTemplate.trim() || DEFAULT_TG_TEMPLATE]);
  }
  if (typeof patch.retentionDays === "number" && Number.isFinite(patch.retentionDays)) {
    const clamped = Math.max(1, Math.min(365, Math.floor(patch.retentionDays)));
    entries.push(["retention_days", String(clamped)]);
  }

  if (entries.length > 0) {
    const stmt = db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );
    await db.batch(entries.map(([k, v]) => stmt.bind(k, v, now)));
  }

  return getSettings(db, defaultRetentionDays);
}

export async function listTelegramRules(db: D1Database): Promise<TelegramRule[]> {
  const rows = await db
    .prepare("SELECT * FROM tg_rules ORDER BY priority ASC, created_at ASC")
    .all<RuleRow>();
  return (rows.results || []).map(mapRuleRow);
}

export interface CreateRuleInput {
  name: string;
  action: RuleAction;
  matchField: RuleMatchField;
  matchType: RuleMatchType;
  pattern: string;
  template?: string | null;
  priority?: number;
  enabled?: boolean;
}

export async function createTelegramRule(
  db: D1Database,
  input: CreateRuleInput
): Promise<TelegramRule> {
  const now = Date.now();
  const rule: TelegramRule = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    action: input.action,
    matchField: input.matchField,
    matchType: input.matchType,
    pattern: input.pattern.trim(),
    template: input.template?.trim() ? input.template.trim() : null,
    priority: Number.isFinite(input.priority) ? Number(input.priority) : 100,
    enabled: input.enabled !== false,
    createdAt: now,
    updatedAt: now,
  };

  await db
    .prepare(
      `INSERT INTO tg_rules (
        id, name, action, match_field, match_type, pattern, template,
        priority, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      rule.id,
      rule.name,
      rule.action,
      rule.matchField,
      rule.matchType,
      rule.pattern,
      rule.template,
      rule.priority,
      rule.enabled ? 1 : 0,
      rule.createdAt,
      rule.updatedAt
    )
    .run();

  return rule;
}

export async function updateTelegramRule(
  db: D1Database,
  id: string,
  patch: Partial<CreateRuleInput>
): Promise<TelegramRule | null> {
  const existing = await db.prepare("SELECT * FROM tg_rules WHERE id = ?").bind(id).first<RuleRow>();
  if (!existing) return null;

  const updated: TelegramRule = {
    ...mapRuleRow(existing),
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    action: patch.action ?? existing.action,
    matchField: patch.matchField ?? existing.match_field,
    matchType: patch.matchType ?? existing.match_type,
    pattern: patch.pattern !== undefined ? patch.pattern.trim() : existing.pattern,
    template:
      patch.template !== undefined
        ? patch.template?.trim() || null
        : existing.template,
    priority:
      patch.priority !== undefined && Number.isFinite(patch.priority)
        ? Number(patch.priority)
        : existing.priority,
    enabled: patch.enabled !== undefined ? patch.enabled : existing.enabled === 1,
    updatedAt: Date.now(),
  };

  await db
    .prepare(
      `UPDATE tg_rules
       SET name = ?, action = ?, match_field = ?, match_type = ?, pattern = ?,
           template = ?, priority = ?, enabled = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      updated.name,
      updated.action,
      updated.matchField,
      updated.matchType,
      updated.pattern,
      updated.template,
      updated.priority,
      updated.enabled ? 1 : 0,
      updated.updatedAt,
      id
    )
    .run();

  return updated;
}

export async function deleteTelegramRule(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM tg_rules WHERE id = ?").bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}
