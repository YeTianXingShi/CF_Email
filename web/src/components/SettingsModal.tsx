import React, { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  Check,
  Plus,
  Settings,
  Trash2,
  X,
  Sparkles,
} from "lucide-react";
import type {
  AppSettings,
  RuleAction,
  RuleMatchField,
  RuleMatchType,
  TelegramRule,
} from "../../../src/types";
import { api } from "../api";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onCleanupDone: (deleted: number) => void;
}

const FIELD_LABELS: Record<RuleMatchField, string> = {
  recipient: "收件人",
  sender: "发件人",
  subject: "主题",
  body: "正文",
  any: "任意字段",
};

const TYPE_LABELS: Record<RuleMatchType, string> = {
  contains: "包含",
  exact: "精确匹配",
  suffix: "后缀匹配",
  regex: "正则匹配",
};

export function SettingsModal({ open, onClose, onCleanupDone }: SettingsModalProps) {
  const [tab, setTab] = useState<"general" | "rules">("general");
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [rules, setRules] = useState<TelegramRule[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [cleaning, setCleaning] = useState(false);

  // New rule form
  const [ruleName, setRuleName] = useState("");
  const [ruleAction, setRuleAction] = useState<RuleAction>("mute");
  const [ruleField, setRuleField] = useState<RuleMatchField>("recipient");
  const [ruleType, setRuleType] = useState<RuleMatchType>("contains");
  const [rulePattern, setRulePattern] = useState("");
  const [rulePriority, setRulePriority] = useState(100);
  const [ruleError, setRuleError] = useState("");

  useEffect(() => {
    if (!open) return;
    void Promise.all([api.getSettings(), api.listRules()]).then(([s, r]) => {
      setSettings(s);
      setRules(r.rules);
    });
  }, [open]);

  if (!open) return null;

  async function handleSaveSettings() {
    if (!settings) return;
    setSaving(true);
    setSavedNotice("");
    try {
      const updated = await api.updateSettings(settings);
      setSettings(updated);
      setSavedNotice("设置已保存");
      setTimeout(() => setSavedNotice(""), 2500);
    } finally {
      setSaving(false);
    }
  }

  async function handleManualCleanup() {
    setCleaning(true);
    try {
      const res = await api.cleanupExpired();
      onCleanupDone(res.deleted);
      setSavedNotice(`已清理 ${res.deleted} 封超过 ${res.retentionDays} 天的邮件`);
      setTimeout(() => setSavedNotice(""), 3500);
    } finally {
      setCleaning(false);
    }
  }

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    setRuleError("");
    if (!ruleName.trim() || !rulePattern.trim()) {
      setRuleError("请填写规则名称和匹配内容");
      return;
    }
    try {
      const created = await api.createRule({
        name: ruleName.trim(),
        action: ruleAction,
        matchField: ruleField,
        matchType: ruleType,
        pattern: rulePattern.trim(),
        priority: rulePriority,
      });
      setRules((prev) =>
        [...prev, created].sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt)
      );
      setRuleName("");
      setRulePattern("");
      setRulePriority(100);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : "添加规则失败");
    }
  }

  async function handleToggleRule(rule: TelegramRule) {
    const updated = await api.updateRule(rule.id, { enabled: !rule.enabled });
    setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
  }

  async function handleDeleteRule(id: string) {
    await api.deleteRule(id);
    setRules((prev) => prev.filter((r) => r.id !== id));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Settings className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-semibold text-sm">系统设置与 Telegram 推送规则</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-slate-200 dark:border-slate-800 px-5 gap-6 text-sm">
          <button
            type="button"
            onClick={() => setTab("general")}
            className={`py-2.5 border-b-2 font-medium transition cursor-pointer ${
              tab === "general"
                ? "border-blue-600 text-blue-600 dark:text-blue-400"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            全局设置与清理
          </button>
          <button
            type="button"
            onClick={() => setTab("rules")}
            className={`py-2.5 border-b-2 font-medium transition cursor-pointer ${
              tab === "rules"
                ? "border-blue-600 text-blue-600 dark:text-blue-400"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            Telegram 规则 ({rules.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === "general" && settings && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium">Telegram 全局推送</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      关闭后仅存 D1，不发任何 TG 通知
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, tgEnabled: !settings.tgEnabled })}
                    className={`w-11 h-6 rounded-full transition relative cursor-pointer ${
                      settings.tgEnabled ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white shadow absolute top-1 transition-transform ${
                        settings.tgEnabled ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                  <label className="block text-sm font-medium">未命中规则时的默认行为</label>
                  <select
                    value={settings.tgDefaultAction}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        tgDefaultAction: e.target.value as RuleAction,
                      })
                    }
                    className="mt-2 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                  >
                    <option value="allow">默认推送（黑名单/静音模式）</option>
                    <option value="mute">默认静音（仅白名单规则推送）</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">邮件保留时长（天）</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Cron 每小时自动清理超过保留期的邮件（默认 7 天）
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={settings.retentionDays}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        retentionDays: Math.max(1, Number.parseInt(e.target.value || "7", 10)),
                      })
                    }
                    className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-sm text-center"
                  />
                  <button
                    type="button"
                    onClick={handleManualCleanup}
                    disabled={cleaning}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {cleaning ? "清理中..." : "立即清理过期"}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Telegram 消息模板（HTML）</label>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  可用变量：<code>{"{{otp_block}}"}</code> <code>{"{{otp}}"}</code>{" "}
                  <code>{"{{subject}}"}</code> <code>{"{{to}}"}</code> <code>{"{{from}}"}</code>{" "}
                  <code>{"{{attachments_line}}"}</code> <code>{"{{web_link}}"}</code>{" "}
                  <code>{"{{body}}"}</code>
                </p>
                <textarea
                  rows={7}
                  value={settings.tgTemplate}
                  onChange={(e) => setSettings({ ...settings, tgTemplate: e.target.value })}
                  className="w-full font-mono text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  {savedNotice && (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      {savedNotice}
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition cursor-pointer disabled:opacity-50"
                >
                  {saving ? "保存中..." : "保存设置"}
                </button>
              </div>
            </>
          )}

          {tab === "rules" && (
            <>
              <form
                onSubmit={handleAddRule}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  新增规则（优先级数值越小越先匹配）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="规则名称（如：静音营销邮件）"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={rulePattern}
                    onChange={(e) => setRulePattern(e.target.value)}
                    placeholder="匹配内容（如：newsletter@ 或 广告）"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <select
                    value={ruleAction}
                    onChange={(e) => setRuleAction(e.target.value as RuleAction)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    <option value="mute">静音不推送</option>
                    <option value="allow">允许推送</option>
                  </select>
                  <select
                    value={ruleField}
                    onChange={(e) => setRuleField(e.target.value as RuleMatchField)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    {Object.entries(FIELD_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ruleType}
                    onChange={(e) => setRuleType(e.target.value as RuleMatchType)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    {Object.entries(TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={rulePriority}
                    onChange={(e) => setRulePriority(Number.parseInt(e.target.value || "100", 10))}
                    placeholder="优先级"
                    title="优先级（数字越小越先执行）"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  />
                </div>
                {ruleError && <p className="text-xs text-red-500">{ruleError}</p>}
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加规则
                </button>
              </form>

              <div className="space-y-2">
                {rules.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    暂无自定义规则，将按全局默认策略处理
                  </div>
                ) : (
                  rules.map((rule) => (
                    <div
                      key={rule.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                        rule.enabled
                          ? "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                          : "border-slate-200/60 dark:border-slate-800/60 opacity-55"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              rule.action === "mute"
                                ? "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300"
                                : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300"
                            }`}
                          >
                            {rule.action === "mute" ? (
                              <BellOff className="w-3 h-3" />
                            ) : (
                              <Bell className="w-3 h-3" />
                            )}
                            {rule.action === "mute" ? "静音" : "推送"}
                          </span>
                          <span className="font-medium text-slate-800 dark:text-slate-100">
                            {rule.name}
                          </span>
                          <span className="text-[11px] text-slate-400">P{rule.priority}</span>
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-1 truncate">
                          {FIELD_LABELS[rule.matchField]} · {TYPE_LABELS[rule.matchType]} ·{" "}
                          <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">
                            {rule.pattern}
                          </code>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule)}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {rule.enabled ? "已启用" : "已停用"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="删除规则"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
