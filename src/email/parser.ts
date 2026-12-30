import PostalMime from "postal-mime";
import type { MailAttachmentMeta, MailLink, MailMessage } from "../types";
import { extractOtpCode } from "./otp";

const MAX_TEXT_LENGTH = 200_000;
const MAX_HTML_LENGTH = 400_000;

export interface ParsedEmailInput {
  raw: ArrayBuffer;
  envelopeFrom: string;
  envelopeTo: string;
  headerMessageId?: string;
}

export async function parseIncomingEmail(input: ParsedEmailInput): Promise<MailMessage> {
  const parser = new PostalMime();
  const parsed = await parser.parse(input.raw);

  const now = Date.now();
  const subject = normalizeInline(parsed.subject || "");
  const recipient = (input.envelopeTo || parsed.to?.[0]?.address || "").trim().toLowerCase();
  const sender = (parsed.from?.address || input.envelopeFrom || "").trim().toLowerCase();
  const senderName = normalizeInline(parsed.from?.name || "");
  const messageId = (parsed.messageId || input.headerMessageId || "").trim();

  const htmlBody = (parsed.html || "").slice(0, MAX_HTML_LENGTH);
  const rawText = parsed.text || (htmlBody ? htmlToText(htmlBody) : "");
  const textBody = normalizeText(rawText).slice(0, MAX_TEXT_LENGTH);

  const links = extractLinks(htmlBody, textBody);
  const attachments: MailAttachmentMeta[] = (parsed.attachments || []).map((att) => ({
    filename: att.filename || "unnamed",
    mimeType: att.mimeType || "application/octet-stream",
    size: typeof att.content === "string" ? att.content.length : att.content.byteLength,
  }));

  const otpCode = extractOtpCode(subject, textBody);

  return {
    id: crypto.randomUUID(),
    messageId,
    recipient,
    sender,
    senderName,
    subject,
    textBody,
    htmlBody,
    otpCode,
    links,
    attachments,
    isRead: false,
    receivedAt: now,
    receivedAtIso: new Date(now).toISOString(),
  };
}

export function extractLinks(html: string, text: string): MailLink[] {
  const links: MailLink[] = [];
  const seen = new Set<string>();

  if (html) {
    const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
    let match: RegExpExecArray | null;
    while ((match = anchorRegex.exec(html)) !== null && links.length < 50) {
      const hrefMatch = match[1].match(/\bhref\s*=\s*(["'])([\s\S]*?)\1/i);
      const rawHref = hrefMatch ? decodeHtmlEntities(hrefMatch[2]).trim() : "";
      const safeHref = sanitizeUrl(rawHref);
      if (!safeHref || seen.has(safeHref)) continue;
      seen.add(safeHref);
      const label = normalizeInline(htmlToText(match[2])).slice(0, 120) || safeHref;
      links.push({ href: safeHref, text: label });
    }
  }

  if (links.length === 0 && text) {
    const urlRegex = /https?:\/\/[^\s<>"')\]]+/gi;
    let match: RegExpExecArray | null;
    while ((match = urlRegex.exec(text)) !== null && links.length < 30) {
      const safeHref = sanitizeUrl(match[0]);
      if (!safeHref || seen.has(safeHref)) continue;
      seen.add(safeHref);
      links.push({ href: safeHref, text: safeHref });
    }
  }

  return links;
}

export function sanitizeUrl(value: string): string {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    return url.href.slice(0, 2048);
  } catch {
    return "";
  }
}

export function htmlToText(html: string): string {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<head[\s\S]*?<\/head>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|section|article|header|footer|main|aside|blockquote|pre|h[1-6]|tr|li)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, " ")
  );
}

export function decodeHtmlEntities(value: string): string {
  return String(value || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&ensp;|&emsp;/gi, " ")
    .replace(/&zwnj;|&zwj;|&lrm;|&rlm;/gi, "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => safeFromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([A-Fa-f0-9]+);/g, (_, code) => safeFromCodePoint(Number.parseInt(code, 16)));
}

function safeFromCodePoint(codePoint: number): string {
  if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return "";
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return "";
  }
}

export function normalizeText(value: string): string {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeInline(value: string): string {
  return normalizeText(value).replace(/\s+/g, " ").trim();
}
