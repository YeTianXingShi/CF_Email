import { describe, expect, it } from "vitest";
import { extractOtpCode } from "../src/email/otp";

describe("extractOtpCode", () => {
  it("extracts Chinese numeric OTP from body", () => {
    expect(extractOtpCode("登录提醒", "您的登录验证码是：482910，5分钟内有效。")).toBe("482910");
  });

  it("extracts English verification code from subject", () => {
    expect(extractOtpCode("Your verification code is 739104", "Please enter this code.")).toBe(
      "739104"
    );
  });

  it("extracts reverse English OTP pattern", () => {
    expect(extractOtpCode("Sign in", "849201 is your OpenAI verification code.")).toBe("849201");
  });

  it("extracts standalone 6-digit code in auth context", () => {
    expect(extractOtpCode("Verify your email", "Use this code to sign in:\n\n591283\n\nThanks")).toBe(
      "591283"
    );
  });

  it("ignores calendar years and unrelated prose", () => {
    expect(extractOtpCode("Annual Report 2026", "Copyright 2026 Acme Corp. No code here.")).toBeNull();
  });
});
