import type { AppSettings, MailMessage, TelegramRule } from "../types";

export interface RuleEvaluation {
  shouldSend: boolean;
  matchedRule: TelegramRule | null;
  template: string;
  reason: string;
}

function getFieldValue(msg: MailMessage, field: TelegramRule["matchField"]): string {
  switch (field) {
    case "recipient":
      return msg.recipient;
    case "sender":
      return `${msg.senderName} ${msg.sender}`.trim();
    case "subject":
      return msg.subject;
    case "body":
      return msg.textBody;
    case "any":
      return [msg.recipient, msg.sender, msg.senderName, msg.subject, msg.textBody].join("\n");
  }
}

export function matchesRule(msg: MailMessage, rule: TelegramRule): boolean {
  const rawValue = getFieldValue(msg, rule.matchField);
  const value = rawValue.toLowerCase();
  const pattern = rule.pattern.trim();
  if (!pattern) return false;

  switch (rule.matchType) {
    case "exact":
      return value === pattern.toLowerCase();
    case "contains":
      return value.includes(pattern.toLowerCase());
    case "suffix":
      return value.endsWith(pattern.toLowerCase());
    case "regex":
      try {
        return new RegExp(pattern, "i").test(rawValue);
      } catch {
        return false;
      }
  }
}

export function evaluateTelegramRules(
  msg: MailMessage,
  settings: AppSettings,
  rules: TelegramRule[]
): RuleEvaluation {
  if (!settings.tgEnabled) {
    return {
      shouldSend: false,
      matchedRule: null,
      template: settings.tgTemplate,
      reason: "global_disabled",
    };
  }

  const activeRules = [...rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

  for (const rule of activeRules) {
    if (matchesRule(msg, rule)) {
      return {
        shouldSend: rule.action === "allow",
        matchedRule: rule,
        template: rule.template || settings.tgTemplate,
        reason: `rule:${rule.name}`,
      };
    }
  }

  return {
    shouldSend: settings.tgDefaultAction === "allow",
    matchedRule: null,
    template: settings.tgTemplate,
    reason: `default:${settings.tgDefaultAction}`,
  };
}
