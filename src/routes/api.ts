import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "../types";
import {
  extractApiToken,
  timingSafeEqualString,
} from "../auth/security";
import {
  DuplicatePrefixError,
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
import { sendTelegramChunks } from "../telegram/notifier";
import {
  buildPrivateChatIdReply,
  getTelegramWebhookInfo,
  registerTelegramWebhook,
  resolveWebhookSecret,
  type TelegramUpdate,
} from "../telegram/webhook";

function validatePrefix(prefix: string): string | null {
  if (!prefix) return "prefix is required";
  if (prefix.includes("@") || /\s/.test(prefix)) {
    return "prefix must not contain '@' or whitespace";
  }
  return null;
}

function validateChatId(chatId: string): string | null {
  if (!chatId) return "chatId is required";
  if (!/^-?\d+$/.test(chatId)) {
    return "chatId must be a valid numeric Telegram ID";
  }
  return null;
}

function parseDefaultRetentionDays(env: Env): number {
  const parsed = Number.parseInt(env.DEFAULT_RETENTION_DAYS || "7", 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 365 ? parsed : 7;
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

  // Public read-only message detail endpoint (accessed via unguessable UUID link from Telegram)
  app.get("/api/public/messages/:id", async (c) => {
    const id = (c.req.param("id") || "").trim();
    if (!id) return c.json({ error: "Not found" }, 404);
    const msg = await getMessageById(c.env.DB, id);
    if (!msg) return c.json({ error: "Not found" }, 404);
    return c.json(msg);
  });

  // Telegram Bot Webhook (verified via X-Telegram-Bot-Api-Secret-Token)
  app.post("/api/telegram/webhook", async (c) => {
    const botToken = (c.env.TG_BOT_TOKEN || "").trim();
    if (!botToken) {
      return c.json({ error: "TG_BOT_TOKEN is not configured" }, 503);
    }

    const expectedSecret = await resolveWebhookSecret(botToken, c.env.TG_WEBHOOK_SECRET);
    const suppliedSecret = (c.req.header("x-telegram-bot-api-secret-token") || "").trim();
    if (!suppliedSecret || !(await timingSafeEqualString(suppliedSecret, expectedSecret))) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const update = (await c.req.json().catch(() => ({}))) as TelegramUpdate;
    const reply = buildPrivateChatIdReply(update);
    if (reply) {
      try {
        await sendTelegramChunks(botToken, reply.chatId, [reply.text]);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "telegram_webhook_reply_error",
            chatId: reply.chatId,
            error: error instanceof Error ? error.message : String(error),
          })
        );
      }
    }

    return c.json({ ok: true });
  });

  // Auth middleware for all /api/v1/* routes (API_TOKEN only)
  app.use("/api/v1/*", async (c, next) => {
    const apiToken = (c.env.API_TOKEN || "").trim();

    if (!apiToken) {
      return c.json({ error: "API_TOKEN is not configured" }, 503);
    }

    const url = new URL(c.req.url);
    const suppliedToken = extractApiToken(c.req.raw, url);
    if (suppliedToken && (await timingSafeEqualString(suppliedToken, apiToken))) {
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
        tgTemplate: typeof body.tgTemplate === "string" ? body.tgTemplate : undefined,
        retentionDays: typeof body.retentionDays === "number" ? body.retentionDays : undefined,
      },
      parseDefaultRetentionDays(c.env)
    );
    return c.json(updated);
  });

  // Telegram Prefix Rules CRUD
  app.get("/api/v1/rules", async (c) => {
    const rules = await listTelegramRules(c.env.DB);
    return c.json({ rules });
  });

  app.post("/api/v1/rules", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const prefix = String(body.prefix ?? "").trim().toLowerCase();
    const chatId = String(body.chatId ?? "").trim();
    const remark = typeof body.remark === "string" ? body.remark.trim() : "";

    const prefixErr = validatePrefix(prefix);
    if (prefixErr) return c.json({ error: prefixErr }, 400);

    const chatIdErr = validateChatId(chatId);
    if (chatIdErr) return c.json({ error: chatIdErr }, 400);

    try {
      const rule = await createTelegramRule(c.env.DB, {
        prefix,
        chatId,
        remark,
        enabled: typeof body.enabled === "boolean" ? body.enabled : true,
      });
      return c.json(rule, 201);
    } catch (err) {
      if (err instanceof DuplicatePrefixError) {
        return c.json({ error: err.message }, 409);
      }
      throw err;
    }
  });

  app.patch("/api/v1/rules/:id", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    let prefix: string | undefined;
    let chatId: string | undefined;

    if (body.prefix !== undefined) {
      prefix = String(body.prefix ?? "").trim().toLowerCase();
      const prefixErr = validatePrefix(prefix);
      if (prefixErr) return c.json({ error: prefixErr }, 400);
    }
    if (body.chatId !== undefined) {
      chatId = String(body.chatId ?? "").trim();
      const chatIdErr = validateChatId(chatId);
      if (chatIdErr) return c.json({ error: chatIdErr }, 400);
    }

    try {
      const updated = await updateTelegramRule(c.env.DB, c.req.param("id"), {
        prefix,
        chatId,
        remark: typeof body.remark === "string" ? body.remark : undefined,
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      });

      if (!updated) return c.json({ error: "Rule not found" }, 404);
      return c.json(updated);
    } catch (err) {
      if (err instanceof DuplicatePrefixError) {
        return c.json({ error: err.message }, 409);
      }
      throw err;
    }
  });

  app.delete("/api/v1/rules/:id", async (c) => {
    const deleted = await deleteTelegramRule(c.env.DB, c.req.param("id"));
    if (!deleted) return c.json({ error: "Rule not found" }, 404);
    return c.json({ ok: true });
  });

  // Telegram Webhook management
  app.get("/api/v1/telegram/webhook", async (c) => {
    const botToken = (c.env.TG_BOT_TOKEN || "").trim();
    if (!botToken) {
      return c.json({ error: "TG_BOT_TOKEN is not configured" }, 503);
    }
    try {
      const info = await getTelegramWebhookInfo(botToken);
      return c.json({ ok: true, webhook: info.result });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502
      );
    }
  });

  app.post("/api/v1/telegram/webhook", async (c) => {
    const botToken = (c.env.TG_BOT_TOKEN || "").trim();
    if (!botToken) {
      return c.json({ error: "TG_BOT_TOKEN is not configured" }, 503);
    }

    const baseUrl = (c.env.APP_URL || new URL(c.req.url).origin).trim().replace(/\/+$/, "");
    const webhookUrl = `${baseUrl}/api/telegram/webhook`;
    const secretToken = await resolveWebhookSecret(botToken, c.env.TG_WEBHOOK_SECRET);

    try {
      const res = await registerTelegramWebhook(botToken, webhookUrl, secretToken);
      return c.json({
        ok: true,
        webhookUrl,
        description: res.description || "Webhook was set",
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502
      );
    }
  });

  return app;
}
