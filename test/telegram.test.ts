import { describe, expect, it } from "vitest";
import { DEFAULT_TG_TEMPLATE } from "../src/db/repository";
import { evaluateTelegramRules } from "../src/telegram/rules";
import { buildTelegramMessages } from "../src/telegram/notifier";
import type { AppSettings, MailMessage, TelegramRule } from "../src/types";

const sampleMsg: MailMessage = {
  id: "msg-abc-123",
  messageId: "<1@example.com>",
  recipient: "shop@zhensnow.uk",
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
  tgDefaultAction: "allow",
  tgTemplate: DEFAULT_TG_TEMPLATE,
  retentionDays: 7,
};

describe("evaluateTelegramRules", () => {
  it("mutes all messages when tgEnabled is false", () => {
    const res = evaluateTelegramRules(sampleMsg, { ...baseSettings, tgEnabled: false }, []);
    expect(res.shouldSend).toBe(false);
    expect(res.reason).toBe("global_disabled");
  });

  it("applies highest-priority matching rule first", () => {
    const rules: TelegramRule[] = [
      {
        id: "r2",
        name: "Allow shop",
        action: "allow",
        matchField: "recipient",
        matchType: "contains",
        pattern: "shop@",
        template: null,
        priority: 20,
        enabled: true,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "r1",
        name: "Mute promo",
        action: "mute",
        matchField: "sender",
        matchType: "contains",
        pattern: "promo@",
        template: null,
        priority: 10,
        enabled: true,
        createdAt: 2,
        updatedAt: 2,
      },
    ];

    const res = evaluateTelegramRules(sampleMsg, baseSettings, rules);
    expect(res.shouldSend).toBe(false);
    expect(res.matchedRule?.id).toBe("r1");
  });

  it("supports whitelist-only mode via tgDefaultAction=mute", () => {
    const res = evaluateTelegramRules(
      sampleMsg,
      { ...baseSettings, tgDefaultAction: "mute" },
      []
    );
    expect(res.shouldSend).toBe(false);
  });
});

describe("buildTelegramMessages", () => {
  it("highlights OTP code, makes recipient/sender click-to-copy, and includes Web detail deep link", () => {
    const chunks = buildTelegramMessages(sampleMsg, DEFAULT_TG_TEMPLATE, "https://mail.zhensnow.uk");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("<code>908172</code>");
    expect(chunks[0]).toContain("<code>shop@zhensnow.uk</code>");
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
