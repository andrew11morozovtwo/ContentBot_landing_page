import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Send, Loader2, Sparkles, RotateCcw } from "lucide-react";

// ─── Session ID (per browser tab) ─────────────────────────────────────────────
function getSessionId(): string {
  let sid = sessionStorage.getItem("__cb_sid__");
  if (!sid) { sid = crypto.randomUUID(); sessionStorage.setItem("__cb_sid__", sid); }
  return sid;
}

// ─── Traffic source from URL ?src= ────────────────────────────────────────────
function getTrafficSource(): string {
  try {
    return new URLSearchParams(window.location.search).get("src") ?? "";
  } catch {
    return "";
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────
interface Message { id: number; role: "assistant" | "user"; text: string; }

const WELCOME: Message = {
  id: 0,
  role: "assistant",
  text: "Привет! Я AI-консультант ContentBot — помогу подобрать тариф и ответить на вопросы перед покупкой.\n\nКак вас зовут и как удобнее связаться — Telegram или телефон?",
};

const API_BASE = "/api";

// ─── Main component ───────────────────────────────────────────────────────────
interface AiConsultantProps { open: boolean; onClose: () => void; }

export function AiConsultant({ open, onClose }: AiConsultantProps) {
  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 300);
  }, [open]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") handleClose(); };
    if (open) window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, messages]);

  const buildHistory = () =>
    messages.slice(1).map((m) => ({ role: m.role, content: m.text }));

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: Message = { id: Date.now(), role: "user", text };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          sessionId: getSessionId(),
          history: buildHistory(),
        }),
      });

      const data = await res.json() as { reply?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Ошибка соединения с сервером.");
      } else {
        const reply: Message = { id: Date.now() + 1, role: "assistant", text: data.reply! };
        setMessages((prev) => [...prev, reply]);
      }
    } catch {
      setError("Сетевая ошибка. Проверьте соединение.");
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    sendReport(messages);
    onClose();
  };

  // Fire-and-forget: send session report if there's a real conversation
  const sendReport = (msgs: Message[]) => {
    const realMsgs = msgs.filter((m) => m.id !== 0);
    if (realMsgs.length === 0) return;
    const history = msgs.map((m) => ({ role: m.role, text: m.text }));
    fetch(`${API_BASE}/chat/session-report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ history, sessionId: getSessionId(), src: getTrafficSource() }),
    }).catch(() => {});
  };

  const handleReset = async () => {
    sendReport(messages);
    await fetch(`${API_BASE}/chat/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: getSessionId() }),
    }).catch(() => {});
    sessionStorage.removeItem("__cb_sid__");
    setMessages([WELCOME]);
    setError(null);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
            onClick={handleClose}
          />

          {/* Dialog */}
          <motion.div
            key="dialog"
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="fixed z-50 bottom-0 left-0 right-0 sm:inset-0 sm:flex sm:items-center sm:justify-center sm:p-4 pointer-events-none"
          >
            <div
              className="pointer-events-auto w-full sm:w-[420px] sm:max-h-[640px] bg-background rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              style={{ maxHeight: "90dvh" }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-primary/5">
                <div className="flex items-center justify-center w-9 h-9 rounded-full bg-primary text-primary-foreground shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm text-foreground leading-none">AI Консультант</p>
                  <p className="text-xs text-muted-foreground mt-0.5">ContentBot · онлайн</p>
                </div>
                {/* Reset */}
                <button
                  onClick={handleReset}
                  title="Начать заново"
                  className="flex items-center justify-center w-8 h-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                {/* Close */}
                <button
                  onClick={handleClose}
                  className="flex items-center justify-center w-8 h-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  aria-label="Закрыть"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0">
                {messages.map((msg) => (
                  <div key={msg.id} className={`flex items-end gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                    {msg.role === "assistant" && (
                      <div className="flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary shrink-0 mb-0.5">
                        <Sparkles className="w-3.5 h-3.5" />
                      </div>
                    )}
                    <div
                      className={`max-w-[80%] px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === "user"
                          ? "bg-primary text-primary-foreground rounded-br-sm"
                          : "bg-muted text-foreground rounded-bl-sm"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))}

                {/* Error */}
                {error && (
                  <div className="flex justify-center">
                    <div className="bg-destructive/10 text-destructive text-xs px-3 py-2 rounded-lg max-w-[90%] text-center">
                      {error}
                    </div>
                  </div>
                )}

                {/* Typing indicator */}
                {loading && (
                  <div className="flex items-end gap-2 justify-start">
                    <div className="flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary shrink-0">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-3 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:300ms]" />
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input */}
              <div className="px-4 py-3 border-t border-border bg-background">
                <div className="flex items-center gap-2 bg-muted rounded-full pl-4 pr-1.5 py-1.5">
                  <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Напишите вопрос..."
                    className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
                    disabled={loading}
                    data-testid="input-consultant-message"
                  />
                  <button
                    onClick={sendMessage}
                    disabled={!input.trim() || loading}
                    className="flex items-center justify-center w-8 h-8 rounded-full bg-primary text-primary-foreground disabled:opacity-40 transition-all hover:bg-primary/90 active:scale-95"
                    aria-label="Отправить"
                    data-testid="button-send-message"
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground text-center mt-2">
                  AI-консультант ContentBot · Андрей Морозов
                </p>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
