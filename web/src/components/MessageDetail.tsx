import React, { useEffect, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  FileText,
  KeyRound,
  Moon,
  Paperclip,
  Sun,
} from "lucide-react";
import type { MailMessage } from "../../../src/types";

interface MessageDetailProps {
  message: MailMessage;
  dark: boolean;
  onToggleTheme: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MessageDetail({ message, dark, onToggleTheme }: MessageDetailProps) {
  const [viewMode, setViewMode] = useState<"html" | "text">("html");
  const [copiedOtp, setCopiedOtp] = useState(false);

  useEffect(() => {
    setViewMode("html");
    setCopiedOtp(false);
  }, [message.id]);

  const showHtml = viewMode === "html" && Boolean(message.htmlBody);

  async function copyOtp() {
    if (!message.otpCode) return;
    await navigator.clipboard.writeText(message.otpCode);
    setCopiedOtp(true);
    setTimeout(() => setCopiedOtp(false), 1800);
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-white dark:bg-slate-900">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2">
          {message.htmlBody && (
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("html")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition cursor-pointer ${
                  viewMode === "html"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                HTML
              </button>
              <button
                type="button"
                onClick={() => setViewMode("text")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition cursor-pointer ${
                  viewMode === "text"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                纯文本
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          title="切换主题"
        >
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      {/* Header & OTP */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
        <h2 className="text-base font-semibold leading-snug break-words">
          {message.subject || "（无主题）"}
        </h2>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="space-y-0.5 min-w-0">
            <div className="truncate">
              <span className="text-slate-400">发件人：</span>
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {message.senderName ? `${message.senderName} <${message.sender}>` : message.sender}
              </span>
            </div>
            <div className="truncate">
              <span className="text-slate-400">收件人：</span>
              <span className="font-mono text-slate-700 dark:text-slate-200">
                {message.recipient}
              </span>
            </div>
          </div>
          <div className="text-[11px] shrink-0">
            {new Date(message.receivedAt).toLocaleString("zh-CN")}
          </div>
        </div>

        {message.otpCode && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="text-xs text-blue-700 dark:text-blue-300">识别到验证码</span>
              <span className="font-mono text-lg font-bold tracking-widest text-blue-700 dark:text-blue-200">
                {message.otpCode}
              </span>
            </div>
            <button
              type="button"
              onClick={copyOtp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              {copiedOtp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedOtp ? "已复制" : "复制"}
            </button>
          </div>
        )}

        {message.attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-0.5">
            {message.attachments.map((att, idx) => (
              <span
                key={`${att.filename}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <Paperclip className="w-3 h-3" />
                <span className="max-w-[180px] truncate">{att.filename}</span>
                <span className="text-slate-400">({formatBytes(att.size)})</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-auto">
        {showHtml ? (
          <iframe
            title="email-html-preview"
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            srcDoc={message.htmlBody}
            className="w-full h-full min-h-[420px] bg-white border-0"
          />
        ) : (
          <pre className="p-5 text-sm leading-relaxed whitespace-pre-wrap break-words font-sans text-slate-800 dark:text-slate-200">
            {message.textBody || "（空正文）"}
          </pre>
        )}
      </div>
    </div>
  );
}
