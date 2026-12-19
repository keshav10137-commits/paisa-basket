"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Magnetic } from "./motion-primitives";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  time: string;
  source?: "groq" | "fallback";
}

const INITIAL_SUGGESTIONS = [
  "📍 What is my delivery location and nearest stores?",
  "💰 Check sample price for Rice and Sunflower Oil",
  "🏆 Which store has the best price right now?",
  "🟢 Check Milk and Atta stock availability",
  "⚡ Zepto vs Blinkit delivery fees in Bengaluru Central",
];

let messageCounter = 0;

function createMessage(
  role: "user" | "assistant",
  content: string,
  source?: "groq" | "fallback"
): Message {
  messageCounter += 1;
  const now = new Date();
  const hours = now.getHours().toString().padStart(2, "0");
  const minutes = now.getMinutes().toString().padStart(2, "0");
  return {
    id: `msg-${messageCounter}`,
    role,
    content,
    time: `${hours}:${minutes}`,
    source,
  };
}

export function Chatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hello! I am PaisaBot. I can compare store baskets across Bengaluru, check live pack prices and delivery fees, and explain your grocery savings in real time.",
      time: "Just now",
      source: "groq",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      inputRef.current?.focus();
    }
  }, [isOpen, messages]);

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
        body: JSON.stringify({ messages: apiMessages }),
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
      const errorMessage = createMessage(
        "assistant",
        "Sorry, I couldn't reach the server right now. You can still build your basket and see deterministic comparisons on the homepage!",
        "fallback"
      );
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
        content:
          "Conversation cleared. How can I help you save on your groceries today?",
        time: "Just now",
        source: "groq",
      },
    ]);
  };

  return (
    <>
      {/* Floating launcher button */}
      {!isOpen && (
        <div style={{ position: "fixed", bottom: "24px", right: "24px", zIndex: 999 }}>
          <Magnetic intensity={0.25}>
            <button
              className="chatbot-launcher"
              style={{ position: "static" }}
              onClick={() => setIsOpen(true)}
              aria-label="Open PaisaBot AI Assistant"
              title="Chat with PaisaBot AI"
            >
              <span className="chatbot-launcher-icon" aria-hidden="true">✨</span>
              <span>Ask PaisaBot</span>
              <span className="chatbot-pulse-dot" aria-hidden="true" />
            </button>
          </Magnetic>
        </div>
      )}

      {/* Floating Chatbot Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="chatbot-window"
            role="dialog"
            aria-label="PaisaBot AI Shopping Assistant"
            aria-modal="false"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
          {/* Header */}
          <div className="chatbot-header">
            <div className="chatbot-title">
              <div className="chatbot-avatar" aria-hidden="true">🤖</div>
              <div className="chatbot-header-text">
                <strong>PaisaBot AI</strong>
                <small style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                  <span className="live-dot" style={{ width: 6, height: 6 }} aria-hidden="true" />
                  Live Bengaluru data · merchant entries labeled separately
                </small>
              </div>
            </div>
            <div className="chatbot-actions">
              <button
                className="chatbot-action-btn"
                onClick={handleClear}
                title="Clear conversation"
                aria-label="Clear chat"
              >
                ↺
              </button>
              <button
                className="chatbot-action-btn"
                onClick={() => setIsOpen(false)}
                title="Close chat"
                aria-label="Close chat"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Messages Container */}
          <div className="chatbot-messages">
            {messages.length === 1 && (
              <div className="chat-welcome">
                <h4>Smart Grocery Savings</h4>
                <p>Tap a question below or type your own:</p>
                <div className="chat-chips">
                  {INITIAL_SUGGESTIONS.map((suggestion) => (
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

            {messages.map((m) => (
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

          {/* Input Bar */}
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
              placeholder="Ask about stores, prices, discounts..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isLoading}
              maxLength={500}
            />
            <button
              type="submit"
              className="chatbot-send-btn"
              disabled={isLoading || !input.trim()}
              aria-label="Send message"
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
