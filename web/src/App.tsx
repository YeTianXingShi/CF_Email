import React, { useCallback, useEffect, useState } from "react";
import type { MailMessage } from "../../src/types";
import { getPublicMessage } from "./api";
import { MessageDetail } from "./components/MessageDetail";

function extractMessageIdFromLocation(): string | null {
  const hashMatch = window.location.hash.match(/^#msg\/(.+)$/);
  if (hashMatch?.[1]) {
    try {
      return decodeURIComponent(hashMatch[1]).trim() || null;
    } catch {
      return null;
    }
  }

  const pathMatch = window.location.pathname.match(/^\/msg\/([^/]+)\/?$/);
  if (pathMatch?.[1]) {
    try {
      return decodeURIComponent(pathMatch[1]).trim() || null;
    } catch {
      return null;
    }
  }

  return null;
}

function NotFoundView() {
  return (
    <div className="h-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
      <div className="text-center font-mono text-sm">404 Not Found</div>
    </div>
  );
}

export function App() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [messageId, setMessageId] = useState<string | null>(() => extractMessageIdFromLocation());
  const [message, setMessage] = useState<MailMessage | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "not_found">(() =>
    extractMessageIdFromLocation() ? "loading" : "not_found"
  );

  const toggleTheme = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("cf-email-theme", next ? "dark" : "light");
      return next;
    });
  }, []);

  useEffect(() => {
    function syncLocation() {
      const nextId = extractMessageIdFromLocation();
      setMessageId(nextId);
      if (!nextId) {
        setMessage(null);
        setStatus("not_found");
      }
    }
    window.addEventListener("hashchange", syncLocation);
    window.addEventListener("popstate", syncLocation);
    return () => {
      window.removeEventListener("hashchange", syncLocation);
      window.removeEventListener("popstate", syncLocation);
    };
  }, []);

  useEffect(() => {
    if (!messageId) {
      setMessage(null);
      setStatus("not_found");
      document.title = "404 Not Found";
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setMessage(null);

    void getPublicMessage(messageId)
      .then((msg) => {
        if (cancelled) return;
        setMessage(msg);
        setStatus("ready");
        document.title = msg.subject || "（无主题）";
      })
      .catch(() => {
        if (cancelled) return;
        setMessage(null);
        setStatus("not_found");
        document.title = "404 Not Found";
      });

    return () => {
      cancelled = true;
    };
  }, [messageId]);

  if (status === "loading") {
    return (
      <div className="h-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-xs text-slate-400">
        Loading...
      </div>
    );
  }

  if (status === "not_found" || !message) {
    return <NotFoundView />;
  }

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950">
      <main className="flex-1 min-h-0 w-full max-w-4xl mx-auto md:my-4 md:rounded-2xl md:border md:border-slate-200 md:dark:border-slate-800 md:shadow-sm overflow-hidden flex flex-col">
        <MessageDetail message={message} dark={dark} onToggleTheme={toggleTheme} />
      </main>
    </div>
  );
}
