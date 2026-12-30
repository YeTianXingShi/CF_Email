import type { AppSettings, MailMessage, TelegramRule } from "../types";

export interface TelegramDispatchPlan {
  shouldSend: boolean;
  chatIds: string[];
  matchedRule: TelegramRule | null;
  template: string;
  reason: string;
}

export function extractRecipientLocalPart(recipient: string): string {
  const normalized = (recipient || "").trim().toLowerCase();
  const atIndex = normalized.indexOf("@");
  return atIndex >= 0 ? normalized.slice(0, atIndex) : normalized;
}

export function findMatchingPrefixRule(
  recipient: string,
  rules: TelegramRule[]
): TelegramRule | null {
  const localPart = extractRecipientLocalPart(recipient);
  if (!localPart) return null;

  const activeRules = [...rules]
    .filter((r) => r.enabled && r.prefix.trim().length > 0 && r.chatId.trim().length > 0)
    .sort((a, b) => b.prefix.trim().length - a.prefix.trim().length || a.createdAt - b.createdAt);

  for (const rule of activeRules) {
    if (localPart.startsWith(rule.prefix.trim().toLowerCase())) {
      return rule;
    }
  }

  return null;
}

export function resolveTelegramDispatch(
  msg: MailMessage,
  settings: AppSettings,
  rules: TelegramRule[],
  defaultChatId?: string
): TelegramDispatchPlan {
  if (!settings.tgEnabled) {
    return {
      shouldSend: false,
      chatIds: [],
      matchedRule: null,
      template: settings.tgTemplate,
      reason: "global_disabled",
    };
  }

  const matchedRule = findMatchingPrefixRule(msg.recipient, rules);
  const targetSet = new Set<string>();

  const cleanDefault = (defaultChatId || "").trim();
  if (cleanDefault) {
    targetSet.add(cleanDefault);
  }
  if (matchedRule) {
    const cleanRuleChat = matchedRule.chatId.trim();
    if (cleanRuleChat) {
      targetSet.add(cleanRuleChat);
    }
  }

  const chatIds = Array.from(targetSet);
  if (chatIds.length === 0) {
    return {
      shouldSend: false,
      chatIds: [],
      matchedRule,
      template: settings.tgTemplate,
      reason: "no_target_chat",
    };
  }

  return {
    shouldSend: true,
    chatIds,
    matchedRule,
    template: settings.tgTemplate,
    reason: matchedRule ? `prefix:${matchedRule.prefix}` : "default_only",
  };
}
