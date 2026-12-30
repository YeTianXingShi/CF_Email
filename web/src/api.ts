import type {
  AppSettings,
  MailMessage,
  MailSummary,
  MailboxSummary,
  RuleAction,
  RuleMatchField,
  RuleMatchType,
  TelegramRule,
} from "../../src/types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, String(data.error || `HTTP ${res.status}`));
  }
  return data as T;
}

export const api = {
  authMe() {
    return requestJson<{ authenticated: boolean; configured: boolean; domain: string }>(
      "/api/auth/me"
    );
  },
  login(password: string) {
    return requestJson<{ ok: boolean; domain: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  },
  logout() {
    return requestJson<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
  },
  listMailboxes() {
    return requestJson<{ domain: string; mailboxes: MailboxSummary[] }>("/api/v1/mailboxes");
  },
  listMessages(params: {
    to?: string;
    q?: string;
    unread?: boolean;
    hasCode?: boolean;
    limit?: number;
    offset?: number;
  }) {
    const qs = new URLSearchParams();
    if (params.to) qs.set("to", params.to);
    if (params.q) qs.set("q", params.q);
    if (params.unread) qs.set("unread", "true");
    if (params.hasCode) qs.set("has_code", "true");
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.offset) qs.set("offset", String(params.offset));
    return requestJson<{ items: MailSummary[]; total: number }>(
      `/api/v1/messages?${qs.toString()}`
    );
  },
  getMessage(id: string) {
    return requestJson<MailMessage>(`/api/v1/messages/${encodeURIComponent(id)}`);
  },
  setMessageRead(id: string, isRead: boolean) {
    return requestJson<{ ok: boolean; isRead: boolean }>(
      `/api/v1/messages/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ isRead }),
      }
    );
  },
  deleteMessage(id: string) {
    return requestJson<{ ok: boolean }>(`/api/v1/messages/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  clearMailbox(to: string) {
    return requestJson<{ ok: boolean; deleted: number }>(
      `/api/v1/messages?to=${encodeURIComponent(to)}`,
      { method: "DELETE" }
    );
  },
  cleanupExpired() {
    return requestJson<{ ok: boolean; deleted: number; retentionDays: number }>(
      "/api/v1/messages?mode=expired",
      { method: "DELETE" }
    );
  },
  getSettings() {
    return requestJson<AppSettings>("/api/v1/settings");
  },
  updateSettings(patch: Partial<AppSettings>) {
    return requestJson<AppSettings>("/api/v1/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },
  listRules() {
    return requestJson<{ rules: TelegramRule[] }>("/api/v1/rules");
  },
  createRule(input: {
    name: string;
    action: RuleAction;
    matchField: RuleMatchField;
    matchType: RuleMatchType;
    pattern: string;
    template?: string | null;
    priority?: number;
    enabled?: boolean;
  }) {
    return requestJson<TelegramRule>("/api/v1/rules", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  updateRule(id: string, patch: Partial<TelegramRule>) {
    return requestJson<TelegramRule>(`/api/v1/rules/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },
  deleteRule(id: string) {
    return requestJson<{ ok: boolean }>(`/api/v1/rules/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
};
