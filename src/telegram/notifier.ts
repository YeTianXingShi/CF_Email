import type { MailMessage } from "../types";

const TELEGRAM_MAX_HTML_LENGTH = 3900;
const TELEGRAM_BODY_CHUNK_LIMIT = 2800;

export function escapeTelegramHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRecipientHtml(msg: MailMessage): string {
  if (!msg.recipient) return "（未知收件人）";
  return `<code>${escapeTelegramHtml(msg.recipient)}</code>`;
}

function formatSenderHtml(msg: MailMessage): string {
  if (msg.senderName && msg.sender && msg.senderName.toLowerCase() !== msg.sender.toLowerCase()) {
    return `<code>${escapeTelegramHtml(msg.senderName)}</code> &lt;<code>${escapeTelegramHtml(msg.sender)}</code>&gt;`;
  }
  const single = msg.sender || msg.senderName;
  if (!single) return "（未知发件人）";
  return `<code>${escapeTelegramHtml(single)}</code>`;
}

function splitPlainBody(text: string, maxLen: number): string[] {
  const cleaned = (text || "").trim() || "（空正文）";
  if (escapeTelegramHtml(cleaned).length <= maxLen) return [cleaned];

  const chunks: string[] = [];
  let rest = cleaned;
  while (rest.length > 0) {
    if (escapeTelegramHtml(rest).length <= maxLen) {
      chunks.push(rest);
      break;
    }

    let cut = Math.min(rest.length, maxLen);
    // Shrink until escaped length fits
    while (cut > 1 && escapeTelegramHtml(rest.slice(0, cut)).length > maxLen) {
      cut = Math.floor(cut * 0.85);
    }

    // Prefer natural break points
    const minBreak = Math.floor(cut * 0.5);
    let chosen = cut;
    for (const sep of ["\n\n", "\n", " "]) {
      const idx = rest.lastIndexOf(sep, cut);
      if (idx >= minBreak) {
        chosen = idx;
        break;
      }
    }

    const piece = rest.slice(0, chosen).trim();
    if (!piece) {
      chunks.push(rest.slice(0, Math.max(1, cut)));
      rest = rest.slice(Math.max(1, cut)).trim();
    } else {
      chunks.push(piece);
      rest = rest.slice(chosen).trim();
    }
  }

  return chunks;
}

export function buildTelegramMessages(
  msg: MailMessage,
  template: string,
  appUrl: string
): string[] {
  const cleanAppUrl = appUrl.replace(/\/+$/, "");
  const detailUrl = `${cleanAppUrl}/#msg/${encodeURIComponent(msg.id)}`;
  const bodyChunks = splitPlainBody(msg.textBody, TELEGRAM_BODY_CHUNK_LIMIT);

  const otpBlock = msg.otpCode
    ? `🔑 <b>验证码：</b><code>${escapeTelegramHtml(msg.otpCode)}</code>\n\n`
    : "";
  const attachmentsLine =
    msg.attachments.length > 0
      ? `<b>附件（${msg.attachments.length}）：</b>${escapeTelegramHtml(
          msg.attachments.map((a) => a.filename).join(", ")
        )}`
      : "";
  const webLink = `🔗 <a href="${escapeTelegramHtml(detailUrl)}">在 Web 中查看详情</a>`;

  const results: string[] = [];

  for (let i = 0; i < bodyChunks.length; i += 1) {
    const escapedBody = escapeTelegramHtml(bodyChunks[i]);
    if (i === 0) {
      const rendered = template
        .replace(/\{\{otp_block\}\}/g, otpBlock)
        .replace(/\{\{otp\}\}/g, msg.otpCode ? `<code>${escapeTelegramHtml(msg.otpCode)}</code>` : "")
        .replace(/\{\{subject\}\}/g, escapeTelegramHtml(msg.subject || "（无主题）"))
        .replace(/\{\{to\}\}/g, formatRecipientHtml(msg))
        .replace(/\{\{from\}\}/g, formatSenderHtml(msg))
        .replace(/\{\{date\}\}/g, escapeTelegramHtml(msg.receivedAtIso))
        .replace(/\{\{attachments_line\}\}/g, attachmentsLine)
        .replace(/\{\{attachments\}\}/g, String(msg.attachments.length))
        .replace(/\{\{web_link\}\}/g, webLink)
        .replace(/\{\{url\}\}/g, escapeTelegramHtml(detailUrl))
        .replace(/\{\{body\}\}/g, escapedBody)
        .replace(/\n{3,}/g, "\n\n")
        .trim();

      results.push(rendered.slice(0, TELEGRAM_MAX_HTML_LENGTH));
    } else {
      const continuation = `<b>正文（${i + 1}/${bodyChunks.length}）</b>\n\n${escapedBody}`;
      results.push(continuation.slice(0, TELEGRAM_MAX_HTML_LENGTH));
    }
  }

  return results;
}

export async function sendTelegramChunks(
  botToken: string,
  chatId: string,
  chunks: string[]
): Promise<void> {
  if (!botToken || !chatId) {
    throw new Error("TG_BOT_TOKEN and TG_CHAT_ID must be configured");
  }

  for (const text of chunks) {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };
    if (!response.ok || !payload.ok) {
      throw new Error(`Telegram API failed (${response.status}): ${payload.description || "unknown"}`);
    }
  }
}
