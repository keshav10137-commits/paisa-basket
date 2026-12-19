"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { Magnetic } from "./motion-primitives";
import {
  getLocaleDirection,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
  LOCALE_METADATA,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type AppLocale,
} from "../../i18n/config";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  time: string;
  source?: "groq" | "fallback";
}

const CHAT_HISTORY_STORAGE_KEY = "paisabasket_chat_messages_v1";

let messageCounter = 0;

function createMessage(
  role: "user" | "assistant",
  content: string,
  source?: "groq" | "fallback",
): Message {
  messageCounter += 1;
  const now = new Date();
  const hours = now.getHours().toString().padStart(2, "0");
  const minutes = now.getMinutes().toString().padStart(2, "0");
  return {
    id: `msg-${Date.now()}-${messageCounter}`,
    role,
    content,
    time: `${hours}:${minutes}`,
    source,
  };
}

export function Chatbot() {
  const router = useRouter();
  const activeLocale = useLocale();
  const t = useTranslations("chatbot");
  const [, startTransition] = useTransition();

  const currentLocale: AppLocale = isSupportedLocale(activeLocale) ? activeLocale : "en";
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(CHAT_HISTORY_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Message[];
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {
        // Ignore sessionStorage errors.
      }
    }
    return [];
  });
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const suggestions = useMemo(
    () => [
      t("suggestion1"),
      t("suggestion2"),
      t("suggestion3"),
      t("suggestion4"),
      t("suggestion5"),
    ],
    [t],
  );

  const displayMessages = useMemo<Message[]>(() => {
    if (messages.length > 0) return messages;
    return [
      {
        id: "welcome",
        role: "assistant",
        content: t("welcome"),
        time: "Just now",
        source: "groq",
      },
    ];
  }, [messages, t]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (messages.length > 0) {
        sessionStorage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-20)));
      } else {
        sessionStorage.removeItem(CHAT_HISTORY_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors.
    }
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      inputRef.current?.focus();
    }
  }, [isOpen, displayMessages]);

  const handleLanguageChange = async (nextLocale: AppLocale) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
      document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = nextLocale;
      document.documentElement.dir = getLocaleDirection(nextLocale);
    }

    try {
      await fetch("/api/preferences/locale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: nextLocale }),
      });
    } catch {
      // Local cookie/storage already updated for guest persistence.
    }

    startTransition(() => {
      router.refresh();
    });
  };

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || isLoading) return;

    const userMessage = createMessage("user", text);
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setInput("");
    setIsLoading(true);

    try {
      const apiMessages = newMessages
        .filter((m) => m.id !== "welcome")
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: apiMessages, locale: currentLocale }),
      });

      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }

      const data = (await res.json()) as {
        message: string;
        model?: string;
        source?: "groq" | "fallback";
      };

      const botMessage = createMessage("assistant", data.message, data.source);
      setMessages((prev) => [...prev, botMessage]);
    } catch {
      const errorMessage = createMessage("assistant", t("errorFallback"), "fallback");
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClear = () => {
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content: t("cleared"),
        time: "Just now",
        source: "groq",
      },
    ]);
  };

  return (
    <>
      {!isOpen && (
        <div style={{ position: "fixed", bottom: "24px", right: "24px", zIndex: 999 }}>
          <Magnetic intensity={0.25}>
            <button
              className="chatbot-launcher"
              data-testid="chatbot-launcher"
              style={{ position: "static" }}
              onClick={() => setIsOpen(true)}
              aria-label={t("launcher")}
              title={t("title")}
            >
              <span className="chatbot-launcher-icon" aria-hidden="true">✨</span>
              <span>{t("launcher")}</span>
              <span className="chatbot-pulse-dot" aria-hidden="true" />
            </button>
          </Magnetic>
        </div>
      )}

      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="chatbot-window"
            data-testid="chatbot-window"
            role="dialog"
            aria-label={t("title")}
            aria-modal="false"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="chatbot-header">
              <div className="chatbot-title">
                <div className="chatbot-avatar" aria-hidden="true">🤖</div>
                <div className="chatbot-header-text">
                  <strong>{t("title")}</strong>
                  <small style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                    <span className="live-dot" style={{ width: 6, height: 6 }} aria-hidden="true" />
                    {t("subtitle")}
                  </small>
                </div>
              </div>
              <div className="chatbot-actions">
                <select
                  data-testid="chatbot-language-selector"
                  aria-label={t("title")}
                  value={currentLocale}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isSupportedLocale(val)) void handleLanguageChange(val);
                  }}
                  style={{
                    fontSize: "11px",
                    padding: "4px 6px",
                    borderRadius: "8px",
                    border: "1px solid rgba(255,255,255,0.28)",
                    background: "rgba(255,255,255,0.14)",
                    color: "inherit",
                    maxWidth: "96px",
                  }}
                >
                  {SUPPORTED_LOCALES.map((code) => (
                    <option key={code} value={code} style={{ color: "#111827" }}>
                      {LOCALE_METADATA[code].nativeName}
                    </option>
                  ))}
                </select>
                <button
                  className="chatbot-action-btn"
                  onClick={handleClear}
                  title={t("clearLabel")}
                  aria-label={t("clearLabel")}
                >
                  ↺
                </button>
                <button
                  className="chatbot-action-btn"
                  onClick={() => setIsOpen(false)}
                  title={t("closeLabel")}
                  aria-label={t("closeLabel")}
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="chatbot-messages">
              {displayMessages.length === 1 && (
                <div className="chat-welcome">
                  <h4>{t("welcomeHeading")}</h4>
                  <p>{t("welcomePrompt")}</p>
                  <div className="chat-chips">
                    {suggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        className="chat-chip"
                        onClick={() => handleSend(suggestion)}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {displayMessages.map((m) => (
                <motion.div
                  key={m.id}
                  className={`chat-bubble ${m.role}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div>{m.content}</div>
                  <span className="chat-meta">{m.time}</span>
                </motion.div>
              ))}

              {isLoading && (
                <div className="chat-typing" aria-label="PaisaBot is typing">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <form
              className="chatbot-input-bar"
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
            >
              <input
                ref={inputRef}
                type="text"
                placeholder={t("placeholder")}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isLoading}
                maxLength={500}
              />
              <button
                type="submit"
                className="chatbot-send-btn"
                disabled={isLoading || !input.trim()}
                aria-label={t("sendLabel")}
              >
                ➤
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
