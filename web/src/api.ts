import type { MailMessage } from "../../src/types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function getPublicMessage(id: string): Promise<MailMessage> {
  const res = await fetch(`/api/public/messages/${encodeURIComponent(id)}`, {
    headers: { accept: "application/json" },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, String(data.error || `HTTP ${res.status}`));
  }
  return data as unknown as MailMessage;
}
