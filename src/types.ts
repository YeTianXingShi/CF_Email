export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  EMAIL_DOMAIN: string;
  APP_URL: string;
  TG_CHAT_ID?: string;
  DEFAULT_RETENTION_DAYS?: string;
  ADMIN_PASSWORD?: string;
  API_TOKEN?: string;
  TG_BOT_TOKEN?: string;
  ONLY_TO?: string;
  ALLOW_FROM?: string;
}

export interface MailAttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export interface MailLink {
  href: string;
  text: string;
}

export interface MailMessage {
  id: string;
  messageId: string;
  recipient: string;
  sender: string;
  senderName: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  otpCode: string | null;
  links: MailLink[];
  attachments: MailAttachmentMeta[];
  isRead: boolean;
  receivedAt: number;
  receivedAtIso: string;
}

export interface MailSummary {
  id: string;
  recipient: string;
  sender: string;
  senderName: string;
  subject: string;
  snippet: string;
  otpCode: string | null;
  attachmentCount: number;
  isRead: boolean;
  receivedAt: number;
  receivedAtIso: string;
}

export interface MailboxSummary {
  recipient: string;
  totalCount: number;
  unreadCount: number;
  latestAt: number;
  latestAtIso: string;
  latestSubject: string;
}

export type RuleAction = "allow" | "mute";
export type RuleMatchField = "recipient" | "sender" | "subject" | "body" | "any";
export type RuleMatchType = "exact" | "contains" | "suffix" | "regex";

export interface TelegramRule {
  id: string;
  name: string;
  action: RuleAction;
  matchField: RuleMatchField;
  matchType: RuleMatchType;
  pattern: string;
  template: string | null;
  priority: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  tgEnabled: boolean;
  tgDefaultAction: RuleAction;
  tgTemplate: string;
  retentionDays: number;
}
