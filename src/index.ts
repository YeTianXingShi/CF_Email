import type { Env } from "./types";
import { createApiApp } from "./routes/api";
import { parseIncomingEmail } from "./email/parser";
import {
  deleteExpiredMessages,
  getSettings,
  listTelegramRules,
  saveMessage,
} from "./db/repository";
import { resolveTelegramDispatch } from "./telegram/rules";
import { buildTelegramMessages, sendTelegramChunks } from "./telegram/notifier";

const apiApp = createApiApp();

function parseDefaultRetentionDays(env: Env): number {
  const parsed = Number.parseInt(env.DEFAULT_RETENTION_DAYS || "7", 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 365 ? parsed : 7;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return apiApp.fetch(request, env, ctx);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },

  async email(message: ForwardableEmailMessage, env: Env, _ctx: ExecutionContext): Promise<void> {
    const onlyTo = (env.ONLY_TO || "").trim().toLowerCase();
    const allowList = (env.ALLOW_FROM || "")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);

    const envelopeTo = String(message.to || "").trim().toLowerCase();
    const envelopeFrom = String(message.from || "").trim().toLowerCase();

    if (onlyTo && envelopeTo !== onlyTo) {
      console.log(JSON.stringify({ event: "email_ignored", reason: "only_to", to: envelopeTo }));
      return;
    }

    if (allowList.length > 0 && !allowList.includes(envelopeFrom)) {
      console.log(JSON.stringify({ event: "email_rejected", reason: "allow_from", from: envelopeFrom }));
      message.setReject("Sender not allowed");
      return;
    }

    // Read single-use raw stream once into ArrayBuffer
    const raw = await new Response(message.raw).arrayBuffer();
    const parsed = await parseIncomingEmail({
      raw,
      envelopeFrom,
      envelopeTo,
      headerMessageId: message.headers.get("message-id") || "",
    });

    await saveMessage(env.DB, parsed);
    console.log(
      JSON.stringify({
        event: "email_saved",
        id: parsed.id,
        to: parsed.recipient,
        from: parsed.sender,
        hasOtp: Boolean(parsed.otpCode),
        attachments: parsed.attachments.length,
      })
    );

    // Resolve Telegram prefix rules and notify targets
    const botToken = (env.TG_BOT_TOKEN || "").trim();
    if (!botToken) {
      console.log(JSON.stringify({ event: "telegram_skipped", reason: "missing_bot_token", id: parsed.id }));
      return;
    }

    try {
      const [settings, rules] = await Promise.all([
        getSettings(env.DB, parseDefaultRetentionDays(env)),
        listTelegramRules(env.DB),
      ]);

      const plan = resolveTelegramDispatch(parsed, settings, rules, env.TG_CHAT_ID);
      if (!plan.shouldSend) {
        console.log(
          JSON.stringify({
            event: "telegram_skipped",
            id: parsed.id,
            reason: plan.reason,
          })
        );
        return;
      }

      const appUrl = (env.APP_URL || "https://mail.zhensnow.uk").trim();
      const chunks = buildTelegramMessages(parsed, plan.template, appUrl);

      const results = await Promise.allSettled(
        plan.chatIds.map(async (chatId) => {
          await sendTelegramChunks(botToken, chatId, chunks);
          return chatId;
        })
      );

      for (let i = 0; i < results.length; i += 1) {
        const res = results[i];
        const chatId = plan.chatIds[i];
        if (res.status === "fulfilled") {
          console.log(
            JSON.stringify({
              event: "telegram_sent",
              id: parsed.id,
              chatId,
              chunks: chunks.length,
              reason: plan.reason,
            })
          );
        } else {
          console.error(
            JSON.stringify({
              event: "telegram_error",
              id: parsed.id,
              chatId,
              error: res.reason instanceof Error ? res.reason.message : String(res.reason),
            })
          );
        }
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "telegram_error",
          id: parsed.id,
          error: error instanceof Error ? error.message : String(error),
        })
      );
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const settings = await getSettings(env.DB, parseDefaultRetentionDays(env));
    const deleted = await deleteExpiredMessages(env.DB, settings.retentionDays);
    console.log(
      JSON.stringify({
        event: "scheduled_cleanup",
        retentionDays: settings.retentionDays,
        deleted,
      })
    );
  },
} satisfies ExportedHandler<Env>;
