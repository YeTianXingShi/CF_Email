import { Hono } from "hono";
import { cors } from "hono/cors";
import type {
  Env,
  RuleAction,
  RuleMatchField,
  RuleMatchType,
} from "../types";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSessionToken,
  extractApiToken,
  getCookieValue,
  timingSafeEqualString,
  verifySessionToken,
} from "../auth/security";
import {
  createTelegramRule,
  deleteExpiredMessages,
  deleteMessageById,
  deleteMessagesByRecipient,
  deleteTelegramRule,
  findLatestMessageSince,
  getMessageById,
  getSettings,
  listMailboxes,
  listMessages,
  listTelegramRules,
  updateMessageRead,
  updateSettings,
  updateTelegramRule,
} from "../db/repository";

const VALID_ACTIONS: RuleAction[] = ["allow", "mute"];
const VALID_FIELDS: RuleMatchField[] = ["recipient", "sender", "subject", "body", "any"];
const VALID_TYPES: RuleMatchType[] = ["exact", "contains", "suffix", "regex"];

function parseDefaultRetentionDays(env: Env): number {
  const parsed = Number.parseInt(env.DEFAULT_RETENTION_DAYS || "7", 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 365 ? parsed : 7;
}

function isSecureRequest(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

function parseBoolParam(val: string | undefined): boolean | undefined {
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createApiApp(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  app.use(
    "/api/v1/*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type"],
    })
  );

  // Health check
  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      service: "cf-email",
      domain: c.env.EMAIL_DOMAIN || "zhensnow.uk",
      timestamp: new Date().toISOString(),
    });
  });

  // Web UI Auth endpoints
  app.get("/api/auth/me", async (c) => {
    const adminPassword = (c.env.ADMIN_PASSWORD || "").trim();
    if (!adminPassword) {
      return c.json({ authenticated: false, configured: false, domain: c.env.EMAIL_DOMAIN });
    }
    const cookie = getCookieValue(c.req.raw);
    const authenticated = await verifySessionToken(cookie, adminPassword);
    return c.json({
      authenticated,
      configured: true,
      domain: c.env.EMAIL_DOMAIN || "zhensnow.uk",
    });
  });

  app.post("/api/auth/login", async (c) => {
    const adminPassword = (c.env.ADMIN_PASSWORD || "").trim();
    if (!adminPassword) {
      return c.json({ error: "ADMIN_PASSWORD is not configured on Worker" }, 503);
    }

    const body = (await c.req.json().catch(() => ({}))) as { password?: string };
    const supplied = String(body.password || "");
    if (!supplied || !(await timingSafeEqualString(supplied, adminPassword))) {
      return c.json({ error: "Invalid password" }, 401);
    }

    const token = await createSessionToken(adminPassword);
    c.header("Set-Cookie", buildSessionCookie(token, isSecureRequest(c.req.raw)));
    return c.json({ ok: true, domain: c.env.EMAIL_DOMAIN || "zhensnow.uk" });
  });

  app.post("/api/auth/logout", (c) => {
    c.header("Set-Cookie", buildClearSessionCookie(isSecureRequest(c.req.raw)));
    return c.json({ ok: true });
  });

  // Auth middleware for all /api/v1/* routes (accepts either API_TOKEN or Admin session cookie)
  app.use("/api/v1/*", async (c, next) => {
    const apiToken = (c.env.API_TOKEN || "").trim();
    const adminPassword = (c.env.ADMIN_PASSWORD || "").trim();

    if (!apiToken && !adminPassword) {
      return c.json({ error: "Authentication secrets are not configured" }, 503);
    }

    const url = new URL(c.req.url);
    const suppliedToken = extractApiToken(c.req.raw, url);
    if (suppliedToken && apiToken && (await timingSafeEqualString(suppliedToken, apiToken))) {
      await next();
      return;
    }

    const sessionCookie = getCookieValue(c.req.raw);
    if (sessionCookie && adminPassword && (await verifySessionToken(sessionCookie, adminPassword))) {
      await next();
      return;
    }

    return c.json(
      { error: "Unauthorized" },
      401,
      { "WWW-Authenticate": "Bearer" }
    );
  });

  // Messages list
  app.get("/api/v1/messages", async (c) => {
    const to = c.req.query("to") || undefined;
    const from = c.req.query("from") || undefined;
    const q = c.req.query("q") || undefined;
    const unread = parseBoolParam(c.req.query("unread"));
    const hasCode = parseBoolParam(c.req.query("has_code"));
    const sinceRaw = c.req.query("since");
    const since = sinceRaw ? Number.parseInt(sinceRaw, 10) : undefined;
    const limit = Number.parseInt(c.req.query("limit") || "30", 10);
    const offset = Number.parseInt(c.req.query("offset") || "0", 10);

    const result = await listMessages(c.env.DB, {
      to,
      from,
      q,
      unread,
      hasCode,
      since: Number.isFinite(since) ? since : undefined,
      limit: Number.isFinite(limit) ? limit : 30,
      offset: Number.isFinite(offset) ? offset : 0,
    });

    return c.json(result);
  });

  // Long-poll wait for incoming message (must be registered before /:id)
  app.get("/api/v1/messages/wait", async (c) => {
    const to = c.req.query("to") || undefined;
    const from = c.req.query("from") || undefined;
    const hasCode = parseBoolParam(c.req.query("has_code")) === true;
    const sinceParam = Number.parseInt(c.req.query("since") || "", 10);
    const since = Number.isFinite(sinceParam) && sinceParam > 0 ? sinceParam : Date.now();
    const timeoutParam = Number.parseInt(c.req.query("timeout") || "20", 10);
    const timeoutSec = Math.min(Math.max(Number.isFinite(timeoutParam) ? timeoutParam : 20, 1), 25);

    const deadline = Date.now() + timeoutSec * 1000;

    while (true) {
      const found = await findLatestMessageSince(c.env.DB, { to, from, hasCode, since });
      if (found) {
        return c.json({ matched: true, message: found });
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return c.json({ matched: false, message: null });
      }
      await sleep(Math.min(1500, remaining));
    }
  });

  // Message detail
  app.get("/api/v1/messages/:id", async (c) => {
    const msg = await getMessageById(c.env.DB, c.req.param("id"));
    if (!msg) return c.json({ error: "Message not found" }, 404);
    return c.json(msg);
  });

  // Mark read / unread
  app.patch("/api/v1/messages/:id", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { isRead?: boolean };
    if (typeof body.isRead !== "boolean") {
      return c.json({ error: "isRead boolean is required" }, 400);
    }
    const updated = await updateMessageRead(c.env.DB, c.req.param("id"), body.isRead);
    if (!updated) return c.json({ error: "Message not found" }, 404);
    return c.json({ ok: true, isRead: body.isRead });
  });

  // Delete single message
  app.delete("/api/v1/messages/:id", async (c) => {
    const deleted = await deleteMessageById(c.env.DB, c.req.param("id"));
    if (!deleted) return c.json({ error: "Message not found" }, 404);
    return c.json({ ok: true });
  });

  // Bulk delete: expired cleanup or clear by recipient mailbox
  app.delete("/api/v1/messages", async (c) => {
    const mode = c.req.query("mode");
    const to = c.req.query("to");

    if (mode === "expired") {
      const settings = await getSettings(c.env.DB, parseDefaultRetentionDays(c.env));
      const deleted = await deleteExpiredMessages(c.env.DB, settings.retentionDays);
      return c.json({ ok: true, mode: "expired", retentionDays: settings.retentionDays, deleted });
    }

    if (to && to.trim()) {
      const deleted = await deleteMessagesByRecipient(c.env.DB, to);
      return c.json({ ok: true, mode: "recipient", recipient: to.trim().toLowerCase(), deleted });
    }

    return c.json({ error: "Provide ?mode=expired or ?to=<email>" }, 400);
  });

  // Mailboxes summary
  app.get("/api/v1/mailboxes", async (c) => {
    const mailboxes = await listMailboxes(c.env.DB);
    return c.json({ domain: c.env.EMAIL_DOMAIN || "zhensnow.uk", mailboxes });
  });

  // Settings
  app.get("/api/v1/settings", async (c) => {
    const settings = await getSettings(c.env.DB, parseDefaultRetentionDays(c.env));
    return c.json(settings);
  });

  app.patch("/api/v1/settings", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const updated = await updateSettings(
      c.env.DB,
      {
        tgEnabled: typeof body.tgEnabled === "boolean" ? body.tgEnabled : undefined,
        tgDefaultAction:
          body.tgDefaultAction === "allow" || body.tgDefaultAction === "mute"
            ? body.tgDefaultAction
            : undefined,
        tgTemplate: typeof body.tgTemplate === "string" ? body.tgTemplate : undefined,
        retentionDays: typeof body.retentionDays === "number" ? body.retentionDays : undefined,
      },
      parseDefaultRetentionDays(c.env)
    );
    return c.json(updated);
  });

  // Telegram Rules CRUD
  app.get("/api/v1/rules", async (c) => {
    const rules = await listTelegramRules(c.env.DB);
    return c.json({ rules });
  });

  app.post("/api/v1/rules", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = String(body.name || "").trim();
    const action = body.action as RuleAction;
    const matchField = body.matchField as RuleMatchField;
    const matchType = body.matchType as RuleMatchType;
    const pattern = String(body.pattern || "").trim();

    if (!name || !pattern) {
      return c.json({ error: "name and pattern are required" }, 400);
    }
    if (!VALID_ACTIONS.includes(action)) {
      return c.json({ error: "Invalid action" }, 400);
    }
    if (!VALID_FIELDS.includes(matchField)) {
      return c.json({ error: "Invalid matchField" }, 400);
    }
    if (!VALID_TYPES.includes(matchType)) {
      return c.json({ error: "Invalid matchType" }, 400);
    }
    if (matchType === "regex") {
      try {
        new RegExp(pattern, "i");
      } catch {
        return c.json({ error: "Invalid regular expression pattern" }, 400);
      }
    }

    const rule = await createTelegramRule(c.env.DB, {
      name,
      action,
      matchField,
      matchType,
      pattern,
      template: typeof body.template === "string" ? body.template : null,
      priority: typeof body.priority === "number" ? body.priority : 100,
      enabled: typeof body.enabled === "boolean" ? body.enabled : true,
    });
    return c.json(rule, 201);
  });

  app.patch("/api/v1/rules/:id", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action !== undefined && !VALID_ACTIONS.includes(body.action as RuleAction)) {
      return c.json({ error: "Invalid action" }, 400);
    }
    if (body.matchField !== undefined && !VALID_FIELDS.includes(body.matchField as RuleMatchField)) {
      return c.json({ error: "Invalid matchField" }, 400);
    }
    if (body.matchType !== undefined && !VALID_TYPES.includes(body.matchType as RuleMatchType)) {
      return c.json({ error: "Invalid matchType" }, 400);
    }

    const updated = await updateTelegramRule(c.env.DB, c.req.param("id"), {
      name: typeof body.name === "string" ? body.name : undefined,
      action: body.action as RuleAction | undefined,
      matchField: body.matchField as RuleMatchField | undefined,
      matchType: body.matchType as RuleMatchType | undefined,
      pattern: typeof body.pattern === "string" ? body.pattern : undefined,
      template:
        body.template === null
          ? null
          : typeof body.template === "string"
            ? body.template
            : undefined,
      priority: typeof body.priority === "number" ? body.priority : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    });

    if (!updated) return c.json({ error: "Rule not found" }, 404);
    return c.json(updated);
  });

  app.delete("/api/v1/rules/:id", async (c) => {
    const deleted = await deleteTelegramRule(c.env.DB, c.req.param("id"));
    if (!deleted) return c.json({ error: "Rule not found" }, 404);
    return c.json({ ok: true });
  });

  return app;
}
