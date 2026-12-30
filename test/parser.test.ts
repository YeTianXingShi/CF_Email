import { describe, expect, it } from "vitest";
import { parseIncomingEmail } from "../src/email/parser";

describe("parseIncomingEmail", () => {
  it("parses MIME multipart email with UTF-8 Chinese subject, HTML links, OTP, and attachment metadata", async () => {
    const rawEmail = [
      "From: Acme Auth <no-reply@acme.example>",
      "To: test-user@zhensnow.uk",
      "Subject: =?UTF-8?B?5oKo55qE6aqM6K+B56CBOiA2NTQzMjE=?=",
      "Message-ID: <msg-1@acme.example>",
      'Content-Type: multipart/mixed; boundary="BOUND"',
      "",
      "--BOUND",
      'Content-Type: text/html; charset="utf-8"',
      "",
      '<p>您好，您的验证码是 <b>654321</b>，点击 <a href="https://acme.example/verify">立即验证</a>。</p>',
      "--BOUND",
      'Content-Type: application/pdf; name="invoice.pdf"',
      'Content-Disposition: attachment; filename="invoice.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      "JVBERi0xLjQK",
      "--BOUND--",
    ].join("\r\n");

    const raw = new TextEncoder().encode(rawEmail).buffer;
    const parsed = await parseIncomingEmail({
      raw,
      envelopeFrom: "no-reply@acme.example",
      envelopeTo: "test-user@zhensnow.uk",
    });

    expect(parsed.subject).toBe("您的验证码: 654321");
    expect(parsed.sender).toBe("no-reply@acme.example");
    expect(parsed.senderName).toBe("Acme Auth");
    expect(parsed.recipient).toBe("test-user@zhensnow.uk");
    expect(parsed.otpCode).toBe("654321");
    expect(parsed.links).toEqual([{ href: "https://acme.example/verify", text: "立即验证" }]);
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0].filename).toBe("invoice.pdf");
    expect(parsed.attachments[0].mimeType).toBe("application/pdf");
    expect(parsed.attachments[0].size).toBeGreaterThan(0);
  });
});
