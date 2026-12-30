import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  timingSafeEqualString,
  verifySessionToken,
} from "../src/auth/security";

describe("security helpers", () => {
  it("compares strings in timing-safe manner", async () => {
    expect(await timingSafeEqualString("secret-123", "secret-123")).toBe(true);
    expect(await timingSafeEqualString("secret-123", "secret-124")).toBe(false);
    expect(await timingSafeEqualString("short", "much-longer-secret")).toBe(false);
  });

  it("signs and verifies HMAC session tokens and rejects tampering", async () => {
    const token = await createSessionToken("super-strong-password");
    expect(await verifySessionToken(token, "super-strong-password")).toBe(true);
    expect(await verifySessionToken(token, "wrong-password")).toBe(false);
    expect(await verifySessionToken(`${token}x`, "super-strong-password")).toBe(false);
  });
});
