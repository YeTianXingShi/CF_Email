import { describe, expect, it } from "vitest";
import { DEFAULT_TG_TEMPLATE } from "../src/db/repository";
import { findMatchingPrefixRule, resolveTelegramDispatch } from "../src/telegram/rules";
import { buildTelegramMessages } from "../src/telegram/notifier";
import { buildPrivateChatIdReply, resolveWebhookSecret } from "../src/telegram/webhook";
import type { AppSettings, MailMessage, TelegramRule } from "../src/types";

const DEFAULT_CHAT_ID = "7456905752";

const sampleMsg: MailMessage = {
  id: "msg-abc-123",
  messageId: "<1@example.com>",
  recipient: "user1_shop@zhensnow.uk",
  sender: "promo@store.example",
  senderName: "Store Promo",
  subject: "您的登录验证码 908172",
  textBody: "验证码 908172，请在5分钟内使用。",
  htmlBody: "",
  otpCode: "908172",
  links: [],
  attachments: [{ filename: "receipt.pdf", mimeType: "application/pdf", size: 1200 }],
  isRead: false,
  receivedAt: 1798610000000,
  receivedAtIso: "2026-12-30T05:53:20.000Z",
};

const baseSettings: AppSettings = {
  tgEnabled: true,
  tgTemplate: DEFAULT_TG_TEMPLATE,
  retentionDays: 7,
};

const sampleRules: TelegramRule[] = [
  {
    id: "r-short",
    prefix: "user",
    chatId: "100001",
    remark: "Generic User",
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "r-long",
    prefix: "user1",
    chatId: "200002",
    remark: "User 1",
    enabled: true,
    createdAt: 2,
    updatedAt: 2,
  },
  {
    id: "r-disabled",
    prefix: "user1_shop",
    chatId: "300003",
    remark: "Disabled Exact Prefix",
    enabled: false,
    createdAt: 3,
    updatedAt: 3,
  },
];

describe("resolveTelegramDispatch", () => {
  it("skips all notifications when tgEnabled is false", () => {
    const res = resolveTelegramDispatch(
      sampleMsg,
      { ...baseSettings, tgEnabled: false },
      sampleRules,
      DEFAULT_CHAT_ID
    );
    expect(res.shouldSend).toBe(false);
    expect(res.chatIds).toEqual([]);
    expect(res.reason).toBe("global_disabled");
  });

  it("matches longest enabled prefix case-insensitively and still includes default chatId", () => {
    const msg: MailMessage = { ...sampleMsg, recipient: "USER1_SHOP@zhensnow.uk" };
    const res = resolveTelegramDispatch(msg, baseSettings, sampleRules, DEFAULT_CHAT_ID);
    expect(res.shouldSend).toBe(true);
    expect(res.matchedRule?.id).toBe("r-long");
    expect(res.chatIds).toEqual([DEFAULT_CHAT_ID, "200002"]);
    expect(res.reason).toBe("prefix:user1");
  });

  it("sends only to default chatId when no prefix rule matches", () => {
    const msg: MailMessage = { ...sampleMsg, recipient: "other@zhensnow.uk" };
    const res = resolveTelegramDispatch(msg, baseSettings, sampleRules, DEFAULT_CHAT_ID);
    expect(res.shouldSend).toBe(true);
    expect(res.matchedRule).toBeNull();
    expect(res.chatIds).toEqual([DEFAULT_CHAT_ID]);
    expect(res.reason).toBe("default_only");
  });

  it("deduplicates when matched rule targets the same chatId as default", () => {
    const rules: TelegramRule[] = [
      {
        id: "r-self",
        prefix: "user1",
        chatId: DEFAULT_CHAT_ID,
        remark: "Admin Self",
        enabled: true,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const res = resolveTelegramDispatch(sampleMsg, baseSettings, rules, DEFAULT_CHAT_ID);
    expect(res.shouldSend).toBe(true);
    expect(res.chatIds).toEqual([DEFAULT_CHAT_ID]);
  });

  it("only matches against the local-part before @", () => {
    const rules: TelegramRule[] = [
      {
        id: "r-domain",
        prefix: "zhensnow",
        chatId: "999999",
        remark: "Domain",
        enabled: true,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    expect(findMatchingPrefixRule("alice@zhensnow.uk", rules)).toBeNull();
  });
});

describe("Telegram webhook helpers", () => {
  it("replies with click-to-copy chat ID for private chat messages", () => {
    const reply = buildPrivateChatIdReply({
      update_id: 1,
      message: {
        message_id: 10,
        chat: { id: 123456789, type: "private", username: "alice" },
        from: { id: 123456789, first_name: "Alice", username: "alice" },
        text: "/start",
      },
    });
    expect(reply).not.toBeNull();
    expect(reply?.chatId).toBe("123456789");
    expect(reply?.text).toContain("<code>123456789</code>");
    expect(reply?.text).toContain("<code>@alice</code>");
  });

  it("ignores group and channel messages", () => {
    const groupReply = buildPrivateChatIdReply({
      update_id: 2,
      message: {
        message_id: 11,
        chat: { id: -1001234567, type: "supergroup" },
        text: "/id",
      },
    });
    expect(groupReply).toBeNull();
  });

  it("uses explicit webhook secret when configured and deterministic fallback otherwise", async () => {
    expect(await resolveWebhookSecret("bot-token", "my-secret")).toBe("my-secret");
    const derived1 = await resolveWebhookSecret("bot-token");
    const derived2 = await resolveWebhookSecret("bot-token");
    expect(derived1).toBe(derived2);
    expect(derived1).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("buildTelegramMessages", () => {
  it("highlights OTP code, makes recipient/sender click-to-copy, and includes Web detail deep link", () => {
    const chunks = buildTelegramMessages(sampleMsg, DEFAULT_TG_TEMPLATE, "https://mail.zhensnow.uk");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("<code>908172</code>");
    expect(chunks[0]).toContain("<code>user1_shop@zhensnow.uk</code>");
    expect(chunks[0]).toContain("<code>Store Promo</code> &lt;<code>promo@store.example</code>&gt;");
    expect(chunks[0]).toContain("https://mail.zhensnow.uk/#msg/msg-abc-123");
    expect(chunks[0]).toContain("receipt.pdf");
  });

  it("splits very long body into multiple safe chunks", () => {
    const longMsg: MailMessage = {
      ...sampleMsg,
      textBody: "A".repeat(7000),
    };
    const chunks = buildTelegramMessages(longMsg, DEFAULT_TG_TEMPLATE, "https://mail.zhensnow.uk");
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(3900);
    }
  });
});
