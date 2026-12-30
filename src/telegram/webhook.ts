import { escapeTelegramHtml } from "./notifier";

export interface TelegramChat {
  id: number | string;
  type?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface TelegramUser {
  id: number | string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface TelegramMessage {
  message_id?: number;
  chat?: TelegramChat;
  from?: TelegramUser;
  text?: string;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
}

export interface ChatIdReply {
  chatId: string;
  text: string;
}

const encoder = new TextEncoder();

/**
 * Returns the webhook secret token used to validate Telegram's
 * X-Telegram-Bot-Api-Secret-Token header. Falls back to a deterministic
 * SHA-256 hex digest derived from TG_BOT_TOKEN when TG_WEBHOOK_SECRET is unset.
 */
export async function resolveWebhookSecret(
  botToken: string,
  configuredSecret?: string
): Promise<string> {
  const explicit = (configuredSecret || "").trim();
  if (explicit) return explicit;

  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`${botToken.trim()}:cf-email-webhook`)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Builds a private-chat reply containing the user's Telegram chat ID.
 * Ignores group/supergroup/channel messages and non-message updates.
 */
export function buildPrivateChatIdReply(update: TelegramUpdate): ChatIdReply | null {
  const message = update?.message;
  if (!message?.chat || message.chat.type !== "private") {
    return null;
  }

  const chatId = String(message.chat.id ?? "").trim();
  if (!chatId) return null;

  const displayName = [message.from?.first_name, message.from?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  const username = message.from?.username || message.chat.username || "";

  const lines: string[] = [
    displayName ? `👋 你好，<b>${escapeTelegramHtml(displayName)}</b>！` : "👋 你好！",
    "",
    `你的 Telegram ID 是：<code>${escapeTelegramHtml(chatId)}</code>`,
  ];

  if (username) {
    lines.push(`用户名：<code>@${escapeTelegramHtml(username)}</code>`);
  }

  lines.push("", "点击上方 ID 即可复制，将其提供给管理员配置邮箱前缀推送规则。");

  return {
    chatId,
    text: lines.join("\n"),
  };
}

export async function registerTelegramWebhook(
  botToken: string,
  webhookUrl: string,
  secretToken: string
): Promise<{ ok: boolean; description?: string; result?: unknown }> {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: secretToken,
      allowed_updates: ["message"],
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: unknown;
  };
  if (!response.ok || !payload.ok) {
    throw new Error(
      `Telegram setWebhook failed (${response.status}): ${payload.description || "unknown"}`
    );
  }
  return {
    ok: true,
    description: payload.description,
    result: payload.result,
  };
}

export async function getTelegramWebhookInfo(
  botToken: string
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`, {
    method: "GET",
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: unknown;
  };
  if (!response.ok || !payload.ok) {
    throw new Error(
      `Telegram getWebhookInfo failed (${response.status}): ${payload.description || "unknown"}`
    );
  }
  return {
    ok: true,
    description: payload.description,
    result: payload.result,
  };
}
