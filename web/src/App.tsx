import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Inbox,
  KeyRound,
  LogOut,
  Mail,
  Menu,
  Moon,
  Paperclip,
  RefreshCw,
  Search,
  Settings,
  Shuffle,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { MailMessage, MailSummary, MailboxSummary } from "../../src/types";
import { api, ApiError } from "./api";
import { LoginView } from "./components/LoginView";
import { MessageDetail } from "./components/MessageDetail";
import { SettingsModal } from "./components/SettingsModal";

function generateRandomAlias(domain: string): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let prefix = "";
  for (let i = 0; i < bytes.length; i += 1) {
    prefix += chars[bytes[i] % chars.length];
  }
  return `${prefix}@${domain}`;
}

function formatShortTime(ts: number): string {
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return new Date(ts).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

function getHashMessageId(): string | null {
  const match = window.location.hash.match(/^#msg\/(.+)$/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export function App() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [authState, setAuthState] = useState<{
    checked: boolean;
    authenticated: boolean;
    configured: boolean;
    domain: string;
  }>({ checked: false, authenticated: false, configured: true, domain: "zhensnow.uk" });

  const [randomAddress, setRandomAddress] = useState("");
  const [copiedRandom, setCopiedRandom] = useState(false);

  const [mailboxes, setMailboxes] = useState<MailboxSummary[]>([]);
  const [selectedMailbox, setSelectedMailbox] = useState<string>("");
  const [filterMode, setFilterMode] = useState<"all" | "unread" | "otp">("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [totalMessages, setTotalMessages] = useState(0);
  const [loadingList, setLoadingList] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(() => getHashMessageId());
  const [detail, setDetail] = useState<MailMessage | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState("");

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 2600);
  }, []);

  const toggleTheme = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("cf-email-theme", next ? "dark" : "light");
      return next;
    });
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const res = await api.authMe();
      setAuthState({
        checked: true,
        authenticated: res.authenticated,
        configured: res.configured,
        domain: res.domain || "zhensnow.uk",
      });
      setRandomAddress((prev) => prev || generateRandomAlias(res.domain || "zhensnow.uk"));
    } catch {
      setAuthState((prev) => ({ ...prev, checked: true, authenticated: false }));
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput.trim()), 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!authState.authenticated) return;
      if (!silent) setLoadingList(true);
      try {
        const [mbRes, msgRes] = await Promise.all([
          api.listMailboxes(),
          api.listMessages({
            to: selectedMailbox || undefined,
            q: searchQuery || undefined,
            unread: filterMode === "unread" ? true : undefined,
            hasCode: filterMode === "otp" ? true : undefined,
            limit: 60,
          }),
        ]);
        setMailboxes(mbRes.mailboxes);
        setMessages(msgRes.items);
        setTotalMessages(msgRes.total);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthState((prev) => ({ ...prev, authenticated: false }));
        }
      } finally {
        if (!silent) setLoadingList(false);
      }
    },
    [authState.authenticated, selectedMailbox, searchQuery, filterMode]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-refresh every 15s
  useEffect(() => {
    if (!authState.authenticated) return;
    const timer = setInterval(() => void loadData(true), 15_000);
    return () => clearInterval(timer);
  }, [authState.authenticated, loadData]);

  // Load selected message detail
  useEffect(() => {
    if (!authState.authenticated || !selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    void api
      .getMessage(selectedId)
      .then(async (msg) => {
        if (cancelled) return;
        setDetail(msg);
        if (!msg.isRead) {
          await api.setMessageRead(msg.id, true).catch(() => {});
          if (!cancelled) {
            setDetail((cur) => (cur && cur.id === msg.id ? { ...cur, isRead: true } : cur));
            setMessages((prev) =>
              prev.map((item) => (item.id === msg.id ? { ...item, isRead: true } : item))
            );
            setMailboxes((prev) =>
              prev.map((mb) =>
                mb.recipient === msg.recipient && mb.unreadCount > 0
                  ? { ...mb, unreadCount: mb.unreadCount - 1 }
                  : mb
              )
            );
          }
        }
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authState.authenticated, selectedId]);

  // Sync URL hash changes
  useEffect(() => {
    function onHashChange() {
      const id = getHashMessageId();
      if (id) setSelectedId(id);
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  function selectMessage(id: string) {
    setSelectedId(id);
    window.location.hash = `msg/${encodeURIComponent(id)}`;
  }

  async function handleCopyRandom() {
    if (!randomAddress) return;
    await navigator.clipboard.writeText(randomAddress);
    setCopiedRandom(true);
    showToast(`已复制 ${randomAddress}`);
    setTimeout(() => setCopiedRandom(false), 1800);
  }

  function handleRegenerateRandom() {
    const next = generateRandomAlias(authState.domain);
    setRandomAddress(next);
    setCopiedRandom(false);
  }

  async function handleToggleRead(msg: MailMessage) {
    const nextRead = !msg.isRead;
    await api.setMessageRead(msg.id, nextRead);
    setDetail({ ...msg, isRead: nextRead });
    setMessages((prev) =>
      prev.map((item) => (item.id === msg.id ? { ...item, isRead: nextRead } : item))
    );
    void loadData(true);
  }

  async function handleDeleteMessage(msg: MailMessage) {
    await api.deleteMessage(msg.id);
    setSelectedId(null);
    setDetail(null);
    window.history.replaceState(null, "", window.location.pathname);
    showToast("邮件已删除");
    void loadData(true);
  }

  async function handleClearMailbox(recipient: string) {
    if (!window.confirm(`确定清空 ${recipient} 下的所有邮件吗？此操作不可撤销。`)) return;
    const res = await api.clearMailbox(recipient);
    if (selectedMailbox === recipient) setSelectedMailbox("");
    if (detail?.recipient === recipient) {
      setSelectedId(null);
      setDetail(null);
    }
    showToast(`已清空 ${recipient}（${res.deleted} 封）`);
    void loadData(true);
  }

  async function handleLogout() {
    await api.logout();
    setAuthState((prev) => ({ ...prev, authenticated: false }));
    setDetail(null);
    setSelectedId(null);
  }

  if (!authState.checked) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-slate-400">
        正在连接 CF Email...
      </div>
    );
  }

  if (!authState.authenticated) {
    return (
      <LoginView
        domain={authState.domain}
        configured={authState.configured}
        dark={dark}
        onToggleTheme={toggleTheme}
        onLoggedIn={() => void checkAuth()}
      />
    );
  }

  const totalUnread = mailboxes.reduce((sum, mb) => sum + mb.unreadCount, 0);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800">
      {/* Brand */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
            <Mail className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight">CF Email</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              @{authState.domain}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="md:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Random Address Generator */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>临时随机地址</span>
            <button
              type="button"
              onClick={handleRegenerateRandom}
              className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
              title="换一个随机地址"
            >
              <Shuffle className="w-3 h-3" />
              换一个
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <code className="flex-1 text-xs font-mono truncate text-slate-800 dark:text-slate-200">
              {randomAddress}
            </code>
            <button
              type="button"
              onClick={handleCopyRandom}
              className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white shrink-0 cursor-pointer"
              title="复制地址"
            >
              {copiedRandom ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Quick Filters */}
      <div className="px-2.5 py-2 space-y-0.5 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setSelectedMailbox("");
            setFilterMode("all");
            setSidebarOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition cursor-pointer ${
            !selectedMailbox && filterMode === "all"
              ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
              : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
          }`}
        >
          <span className="flex items-center gap-2">
            <Inbox className="w-3.5 h-3.5" />
            全部邮件
          </span>
          {totalUnread > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-blue-600 text-white">
              {totalUnread}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedMailbox("");
            setFilterMode("otp");
            setSidebarOpen(false);
          }}
          className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition cursor-pointer ${
            !selectedMailbox && filterMode === "otp"
              ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
              : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          仅验证码邮件
        </button>
      </div>

      {/* Mailboxes */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
        <div className="px-2 py-1 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
          收件地址 ({mailboxes.length})
        </div>
        {mailboxes.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-400">暂无收件记录</div>
        ) : (
          mailboxes.map((mb) => {
            const active = selectedMailbox === mb.recipient;
            return (
              <div
                key={mb.recipient}
                className={`group flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs transition ${
                  active
                    ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMailbox(mb.recipient);
                    setFilterMode("all");
                    setSidebarOpen(false);
                  }}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono truncate">{mb.recipient.split("@")[0]}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {mb.unreadCount > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white">
                          {mb.unreadCount}
                        </span>
                      ) : (
                        mb.totalCount
                      )}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearMailbox(mb.recipient)}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer transition"
                  title={`清空 ${mb.recipient}`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          设置与规则
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          title="切换主题"
        >
          {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
          title="退出登录"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-full flex overflow-hidden bg-white dark:bg-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-64 shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile Drawer Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/50"
            onClick={() => setSidebarOpen(false)}
          />
        </div>
      )}

      {/* Middle Message List */}
      <section
        className={`${
          selectedId ? "hidden lg:flex" : "flex"
        } flex-col w-full lg:w-96 shrink-0 border-r border-slate-200 dark:border-slate-800 h-full bg-white dark:bg-slate-900`}
      >
        <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="md:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Menu className="w-4 h-4" />
              </button>
              <h2 className="text-sm font-semibold truncate">
                {selectedMailbox || (filterMode === "otp" ? "验证码邮件" : "全部邮件")}
              </h2>
              <span className="text-xs text-slate-400">({totalMessages})</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="刷新"
            >
              <RefreshCw className={`w-4 h-4 ${loadingList ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索主题、发件人、正文或验证码..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {messages.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              {loadingList ? "加载中..." : "当前筛选下暂无邮件"}
            </div>
          ) : (
            messages.map((item) => {
              const active = selectedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectMessage(item.id)}
                  className={`w-full text-left px-4 py-3 transition cursor-pointer ${
                    active
                      ? "bg-blue-50/80 dark:bg-blue-950/40"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!item.isRead && (
                        <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                      )}
                      <span
                        className={`text-xs truncate ${
                          item.isRead
                            ? "text-slate-600 dark:text-slate-400"
                            : "font-semibold text-slate-900 dark:text-slate-100"
                        }`}
                      >
                        {item.senderName || item.sender}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatShortTime(item.receivedAt)}
                    </span>
                  </div>

                  <div
                    className={`text-xs truncate mb-1 ${
                      item.isRead
                        ? "text-slate-700 dark:text-slate-300"
                        : "font-semibold text-slate-900 dark:text-white"
                    }`}
                  >
                    {item.subject || "（无主题）"}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 truncate">
                      {item.snippet || item.recipient}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.otpCode && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-200 font-mono text-[10px] font-semibold">
                          {item.otpCode}
                        </span>
                      )}
                      {item.attachmentCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                          <Paperclip className="w-3 h-3" />
                          {item.attachmentCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Message Detail */}
      <main className={`${selectedId ? "flex" : "hidden lg:flex"} flex-1 h-full min-w-0`}>
        <MessageDetail
          message={detail}
          loading={loadingDetail}
          onBack={() => {
            setSelectedId(null);
            window.history.replaceState(null, "", window.location.pathname);
          }}
          onToggleRead={(m) => void handleToggleRead(m)}
          onDelete={(m) => void handleDeleteMessage(m)}
        />
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onCleanupDone={(deleted) => {
          showToast(`已清理 ${deleted} 封过期邮件`);
          void loadData(true);
        }}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
