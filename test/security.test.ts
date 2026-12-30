import { describe, expect, it } from "vitest";
import { extractApiToken, timingSafeEqualString } from "../src/auth/security";

describe("security helpers", () => {
  it("compares strings in timing-safe manner", async () => {
    expect(await timingSafeEqualString("secret-123", "secret-123")).toBe(true);
    expect(await timingSafeEqualString("secret-123", "secret-124")).toBe(false);
    expect(await timingSafeEqualString("short", "much-longer-secret")).toBe(false);
  });

  it("extracts API token from Bearer header or query parameter", () => {
    const bearerReq = new Request("https://mail.zhensnow.uk/api/v1/messages", {
      headers: { Authorization: "Bearer my-token-123" },
    });
    expect(extractApiToken(bearerReq, new URL(bearerReq.url))).toBe("my-token-123");

    const queryReq = new Request("https://mail.zhensnow.uk/api/v1/messages?token=query-token-456");
    expect(extractApiToken(queryReq, new URL(queryReq.url))).toBe("query-token-456");

    const noTokenReq = new Request("https://mail.zhensnow.uk/api/v1/messages");
    expect(extractApiToken(noTokenReq, new URL(noTokenReq.url))).toBe("");
  });
});
