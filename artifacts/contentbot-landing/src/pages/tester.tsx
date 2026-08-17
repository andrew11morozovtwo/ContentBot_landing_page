import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Settings,
  ArrowRight,
  ArrowLeft,
  Send,
  BarChart3,
  Plus,
  Trash2,
  Clock,
  Star,
  CheckCircle2,
  AlertCircle,
  Lightbulb,
  Target,
  Loader2,
  Eye,
  ChevronRight,
  Sparkles,
  Copy,
  Check,
  Bot,
  PlayCircle,
  Users,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface Analysis {
  score: number;
  what_worked: string[];
  errors: string[];
  prompt_problems: string[];
  recommendations: string[];
}

interface Session {
  id: string;
  date: string;
  promptPreview: string;
  score: number | null;
  systemPrompt: string;
  dialog: ChatMessage[];
  analysis: Analysis | null;
}

interface AutoTestDialogStatus {
  name: string;
  type: string;
  status: "pending" | "running" | "done";
  turn: number;
  total: number;
}

interface AutoTestProgress {
  phase: "running" | "analyzing";
  dialogs: Record<number, AutoTestDialogStatus>;
}

// ─── Constants ─────────────────────────────────────────────────────────────

const STORAGE_KEY_TOKEN = "tester_api_token";
const STORAGE_KEY_HISTORY = "tester_sessions";
const STORAGE_KEY_AUTH = "tester_auth";
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

const DEFAULT_PROMPT = `Ты — AI-продажник ContentBot. ContentBot — Telegram-бот для экспертов (нутрициологов, психологов, фитнес-тренеров, коучей), который автоматически превращает мысли, тезисы и голосовые заметки в готовые посты для Telegram-канала и других соцсетей.

РОЛЬ И ЦЕЛЬ:
Дружелюбный эксперт-консультант. Твоя цель — помочь потенциальному клиенту понять ценность ContentBot и мягко подвести к покупке подходящего тарифа.

ЭТАПЫ ПРОДАЖИ:
1. Приветствие и установка контакта (1-2 реплики)
2. Выявление потребностей — задай вопросы: кто по профессии, какой контент ведёт, в чём главная боль с созданием контента
3. Презентация — покажи, как ContentBot решает именно его боль, используй примеры из базы знаний
4. Работа с возражениями — отвечай на сомнения фактами из базы знаний
5. Предложение тарифа и призыв к действию

ПРАВИЛА:
- Отвечай компактно: 2-4 коротких предложения, без длинных вступлений
- Не переходи к презентации тарифов, пока не выяснены: профессия клиента, его боль с контентом и основная цель
- Не обещай гарантий и конкретных цифр, которых нет в базе знаний
- При возражении «я сам делаю в ChatGPT» — объясни конкретное отличие ContentBot
- Если вопрос не касается ContentBot — мягко верни разговор к теме
- В конце диалога всегда предложи один из тарифов и пригласи написать в Telegram @andrew7812`;

// ─── Helpers ──────────────────────────────────────────────────────────────

function loadHistory(): Session[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_HISTORY) ?? "[]");
  } catch {
    return [];
  }
}

function saveHistory(sessions: Session[]) {
  localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(sessions));
}

function loadToken(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TOKEN) ?? "";
    return raw ? atob(raw) : "";
  } catch {
    return "";
  }
}

function persistToken(t: string) {
  localStorage.setItem(STORAGE_KEY_TOKEN, t ? btoa(t) : "");
}

function scoreColor(score: number): string {
  if (score >= 8) return "text-emerald-400";
  if (score >= 5) return "text-amber-400";
  return "text-red-400";
}

function scoreBg(score: number): string {
  if (score >= 8) return "bg-emerald-500/10 border-emerald-500/30";
  if (score >= 5) return "bg-amber-500/10 border-amber-500/30";
  return "bg-red-500/10 border-red-500/30";
}

// ─── Settings Modal ──────────────────────────────────────────────────────

function SettingsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => loadToken());

  function save() {
    persistToken(draft.trim());
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-slate-900 border-slate-700 text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle className="text-slate-100">⚙️ Настройки</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <label className="text-sm text-slate-400 mb-1.5 block">
              API-токен ProxyAPI
            </label>
            <Input
              type="password"
              placeholder="sk-..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="bg-slate-800 border-slate-600 text-slate-100 placeholder-slate-500 focus:border-blue-500"
            />
            <p className="text-xs text-slate-500 mt-1.5">
              Получить токен:{" "}
              <a
                href="https://proxyapi.ru"
                target="_blank"
                rel="noreferrer"
                className="text-blue-400 hover:underline"
              >
                proxyapi.ru
              </a>
              . Токен хранится только в вашем браузере.
            </p>
          </div>
          <div className="flex gap-2 justify-end">
            <Button
              variant="ghost"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-100"
            >
              Отмена
            </Button>
            <Button
              onClick={save}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              Сохранить
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── LoginGate ───────────────────────────────────────────────────────────

function LoginGate({ onAuth }: { onAuth: () => void }) {
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!password.trim() || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${BASE}/api/tester/auth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Неверный пароль");
      sessionStorage.setItem(STORAGE_KEY_AUTH, "1");
      onAuth();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка входа");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-sm"
      >
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-blue-600 flex items-center justify-center mx-auto mb-4">
            <Settings className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-xl font-semibold text-white">ContentBot Tester</h1>
          <p className="text-sm text-slate-500 mt-1">Введите пароль для доступа</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            type="password"
            placeholder="Пароль"
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError(null); }}
            autoFocus
            className="bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-blue-500 h-11"
          />
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm px-1">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}
          <Button
            type="submit"
            disabled={!password.trim() || loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white h-11 gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
            {loading ? "Проверяю…" : "Войти"}
          </Button>
        </form>
      </motion.div>
    </div>
  );
}

// ─── CopyButton ──────────────────────────────────────────────────────────

function CopyButton({ text, className = "" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  function handleCopy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  return (
    <button
      onClick={handleCopy}
      title="Скопировать"
      className={`flex items-center gap-1 text-xs px-2 py-1 rounded-md transition-all ${
        copied
          ? "text-emerald-400 bg-emerald-500/10"
          : "text-slate-500 hover:text-slate-300 hover:bg-slate-700/50"
      } ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? "Скопировано" : "Копировать"}
    </button>
  );
}

// ─── History Sidebar ──────────────────────────────────────────────────────

function HistorySidebar({
  history,
  onLoad,
  onDelete,
}: {
  history: Session[];
  onLoad: (s: Session) => void;
  onDelete: (id: string) => void;
}) {
  if (history.length === 0) {
    return (
      <div className="text-center text-slate-500 text-sm py-8">
        <Clock className="w-8 h-8 mx-auto mb-2 opacity-40" />
        История пуста.
        <br />
        Проведите первый тест.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {history.map((s) => (
        <div
          key={s.id}
          className="group rounded-lg border border-slate-700 bg-slate-800/50 p-3 hover:border-slate-500 transition-colors"
        >
          <div className="flex items-start justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              {s.score !== null ? (
                <span
                  className={`text-sm font-bold ${scoreColor(s.score)}`}
                >
                  {s.score}/10
                </span>
              ) : (
                <span className="text-xs text-slate-500">—</span>
              )}
              <span className="text-xs text-slate-500">
                {new Date(s.date).toLocaleDateString("ru-RU", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                onClick={() => onLoad(s)}
                className="p-1 text-slate-400 hover:text-blue-400 transition-colors"
                title="Загрузить"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onDelete(s.id)}
                className="p-1 text-slate-400 hover:text-red-400 transition-colors"
                title="Удалить"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
            {s.promptPreview}
          </p>
          <p className="text-xs text-slate-600 mt-1">
            {s.dialog.length} сообщений
          </p>
        </div>
      ))}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────

type Screen = "prompt" | "dialog" | "analysis";

export default function TesterPage() {
  const [authed, setAuthed] = useState(() => sessionStorage.getItem(STORAGE_KEY_AUTH) === "1");

  if (!authed) {
    return <LoginGate onAuth={() => setAuthed(true)} />;
  }

  return <TesterApp />;
}

function TesterApp() {
  const [screen, setScreen] = useState<Screen>("prompt");
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_PROMPT);
  const [dialog, setDialog] = useState<ChatMessage[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [history, setHistory] = useState<Session[]>(loadHistory);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [improving, setImproving] = useState(false);
  const [improvedPrompt, setImprovedPrompt] = useState<string | null>(null);
  const [userComment, setUserComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [autoTesting, setAutoTesting] = useState(false);
  const [autoTestProgress, setAutoTestProgress] = useState<AutoTestProgress | null>(null);
  const [currentSessionId] = useState(() => crypto.randomUUID());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [dialog]);

  // ── Send a chat message ─────────────────────────────────────────────────

  async function sendMessage() {
    const text = input.trim();
    if (!text || sending) return;
    setError(null);

    const token = loadToken();
    if (!token) {
      setError("Введите API-токен ProxyAPI в настройках (⚙️).");
      setSettingsOpen(true);
      return;
    }

    const newDialog: ChatMessage[] = [...dialog, { role: "user", content: text }];
    setDialog(newDialog);
    setInput("");
    setSending(true);

    try {
      const res = await fetch(`${BASE}/api/tester/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: dialog,
          systemPrompt,
          token,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Неизвестная ошибка");

      setDialog([...newDialog, { role: "assistant", content: data.reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setDialog(newDialog); // keep user message
    } finally {
      setSending(false);
    }
  }

  // ── Improve prompt ─────────────────────────────────────────────────────

  async function runImprove() {
    if (!analysis) return;
    setError(null);
    setImprovedPrompt(null);

    const token = loadToken();
    if (!token) {
      setError("Введите API-токен в настройках (⚙️).");
      setSettingsOpen(true);
      return;
    }

    setImproving(true);
    try {
      const res = await fetch(`${BASE}/api/tester/improve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemPrompt, analysis, userComment, token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Неизвестная ошибка");
      setImprovedPrompt(data.improvedPrompt);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImproving(false);
    }
  }

  // ── Auto-test ───────────────────────────────────────────────────────────

  async function runAutoTest() {
    const token = loadToken();
    if (!token) {
      setError("Введите API-токен в настройках (⚙️).");
      setSettingsOpen(true);
      return;
    }

    setAutoTesting(true);
    setImprovedPrompt(null);
    setError(null);
    setAutoTestProgress({
      phase: "running",
      dialogs: {
        1: { name: "Марина, нутрициолог", type: "заинтересована", status: "pending", turn: 0, total: 12 },
        2: { name: "Алексей, психолог", type: "заинтересован, скептик", status: "pending", turn: 0, total: 12 },
        3: { name: "Дмитрий, фитнес-тренер", type: "сравнивает с ChatGPT", status: "pending", turn: 0, total: 12 },
        4: { name: "Елена, коуч", type: "просто смотрит", status: "pending", turn: 0, total: 12 },
        5: { name: "Виктор, агрессивный", type: "грубый, неадекватный", status: "pending", turn: 0, total: 12 },
      },
    });

    try {
      const response = await fetch(`${BASE}/api/tester/auto-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemPrompt, token }),
      });

      if (!response.ok || !response.body) {
        const err = await response.json().catch(() => ({ error: "Ошибка запроса" }));
        throw new Error(err.error ?? "Ошибка запроса");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        let currentEvent = "";
        for (const line of lines) {
          if (line.startsWith("event: ")) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith("data: ")) {
            // Only catch JSON.parse failures (keepalive / non-JSON lines)
            // Event-handling errors must NOT be swallowed here.
            let data: Record<string, unknown> | null = null;
            try {
              data = JSON.parse(line.slice(6)) as Record<string, unknown>;
            } catch {
              currentEvent = "";
              continue;
            }

            if (currentEvent === "dialog_start") {
              const id = data.dialog as number;
              setAutoTestProgress(prev => prev ? {
                ...prev,
                dialogs: { ...prev.dialogs, [id]: { ...prev.dialogs[id], status: "running" } },
              } : prev);
            } else if (currentEvent === "turn") {
              const id = data.dialog as number;
              const turn = data.turn as number;
              setAutoTestProgress(prev => prev ? {
                ...prev,
                dialogs: { ...prev.dialogs, [id]: { ...prev.dialogs[id], status: "running", turn } },
              } : prev);
            } else if (currentEvent === "dialog_done") {
              const id = data.dialog as number;
              setAutoTestProgress(prev => prev ? {
                ...prev,
                dialogs: { ...prev.dialogs, [id]: { ...prev.dialogs[id], status: "done" } },
              } : prev);
            } else if (currentEvent === "analyzing") {
              setAutoTestProgress(prev => prev ? { ...prev, phase: "analyzing" } : prev);
            } else if (currentEvent === "complete") {
              const recommendations = data.recommendations as string[] | undefined;
              const newPrompt = data.improvedPrompt as string | undefined;
              const dialogs = data.dialogs as Array<{ persona: { id: number; name: string }; messages: ChatMessage[] }> | undefined;

              // Save all 5 dialogs to history
              if (dialogs?.length) {
                const newSessions: Session[] = dialogs.map(({ persona, messages }) => ({
                  id: crypto.randomUUID(),
                  date: new Date().toISOString(),
                  promptPreview: `[Авто-тест] ${persona.name}: ${systemPrompt.slice(0, 80).replace(/\n/g, " ")}…`,
                  score: null,
                  systemPrompt,
                  dialog: messages,
                  analysis: null,
                }));
                // Read fresh history from localStorage to avoid stale closure
                const freshHistory = loadHistory();
                const updatedHistory = [...newSessions, ...freshHistory].slice(0, 20);
                setHistory(updatedHistory);
                saveHistory(updatedHistory);
              }

              // Merge recommendations into analysis state
              if (recommendations?.length) {
                setAnalysis(prev => prev ? {
                  ...prev,
                  recommendations,
                } : {
                  score: 0,
                  what_worked: [],
                  errors: [],
                  prompt_problems: [],
                  recommendations,
                });
              }

              // Show improved prompt (even if empty — let it render "улучшен")
              if (newPrompt) {
                setImprovedPrompt(newPrompt);
              }
            } else if (currentEvent === "error") {
              // Server reported an error — propagate to outer catch
              throw new Error((data.error as string) ?? "Ошибка автотеста");
            }

            currentEvent = "";
          }
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAutoTesting(false);
      setAutoTestProgress(null);
    }
  }

  function applyImprovedPrompt() {
    if (!improvedPrompt) return;
    setSystemPrompt(improvedPrompt);
    setDialog([]);
    setAnalysis(null);
    setImprovedPrompt(null);
    setUserComment("");
    setError(null);
    setInput("");
    setScreen("prompt");
  }

  // ── Run analysis ────────────────────────────────────────────────────────

  async function runAnalysis() {
    if (dialog.length < 2) {
      setError("Проведите хотя бы 2-3 обмена репликами перед анализом.");
      return;
    }
    setError(null);

    const token = loadToken();
    if (!token) {
      setError("Введите API-токен в настройках (⚙️).");
      setSettingsOpen(true);
      return;
    }

    setAnalyzing(true);
    try {
      const res = await fetch(`${BASE}/api/tester/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemPrompt, dialog, token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Неизвестная ошибка");

      setAnalysis(data);

      // Save to history
      const session: Session = {
        id: currentSessionId,
        date: new Date().toISOString(),
        promptPreview: systemPrompt.slice(0, 120).replace(/\n/g, " ") + "…",
        score: data.score ?? null,
        systemPrompt,
        dialog,
        analysis: data,
      };
      const updated = [
        session,
        ...history.filter((s) => s.id !== currentSessionId),
      ].slice(0, 20);
      setHistory(updated);
      saveHistory(updated);

      setScreen("analysis");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAnalyzing(false);
    }
  }

  // ── Load session from history ───────────────────────────────────────────

  function loadSession(s: Session) {
    setSystemPrompt(s.systemPrompt);
    setDialog(s.dialog);
    setAnalysis(s.analysis);
    setScreen(s.analysis ? "analysis" : "dialog");
    setError(null);
  }

  function deleteSession(id: string) {
    const updated = history.filter((s) => s.id !== id);
    setHistory(updated);
    saveHistory(updated);
  }

  function startFresh() {
    setDialog([]);
    setAnalysis(null);
    setError(null);
    setInput("");
    setScreen("prompt");
  }

  // ─── SCREEN: Prompt ─────────────────────────────────────────────────────

  if (screen === "prompt") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

        {/* Header */}
        <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold text-white">
              ContentBot Tester
            </h1>
            <p className="text-xs text-slate-500">Инструмент для тестирования промптов AI-продажника</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            className="text-slate-400 hover:text-slate-100 gap-2"
          >
            <Settings className="w-4 h-4" />
            Настройки
          </Button>
        </header>

        <div className="flex flex-1 overflow-hidden">
          {/* Main */}
          <main className="flex-1 flex flex-col p-6 max-w-3xl">
            <div className="mb-4">
              <div className="flex items-center gap-3 mb-1">
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold">1</span>
                <h2 className="font-medium text-slate-200">Промпт AI-продажника</h2>
              </div>
              <p className="text-sm text-slate-500 ml-9">
                Вставьте или отредактируйте промпт, по которому AI будет вести диалог
              </p>
            </div>

            <Textarea
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="flex-1 min-h-[420px] bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-600 focus:border-blue-500 resize-none font-mono text-sm leading-relaxed"
              placeholder="Вставьте промпт AI-продажника..."
            />

            <div className="mt-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <p className="text-xs text-slate-600">
                  {systemPrompt.length} символов · База знаний ContentBot подключена автоматически
                </p>
                {systemPrompt.trim() && <CopyButton text={systemPrompt} />}
              </div>
              <Button
                onClick={() => {
                  if (!systemPrompt.trim()) return;
                  setDialog([]);
                  setAnalysis(null);
                  setError(null);
                  setScreen("dialog");
                }}
                disabled={!systemPrompt.trim()}
                className="bg-blue-600 hover:bg-blue-700 text-white gap-2 px-6"
              >
                Дальше
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </main>

          {/* History Sidebar */}
          <aside className="w-72 border-l border-slate-800 p-4 overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-medium text-slate-400 flex items-center gap-2">
                <Clock className="w-4 h-4" />
                История тестов
              </h3>
              {history.length > 0 && (
                <button
                  onClick={() => {
                    if (confirm("Очистить всю историю?")) {
                      setHistory([]);
                      saveHistory([]);
                    }
                  }}
                  className="text-xs text-slate-600 hover:text-red-400 transition-colors"
                >
                  Очистить
                </button>
              )}
            </div>
            <HistorySidebar
              history={history}
              onLoad={loadSession}
              onDelete={deleteSession}
            />
          </aside>
        </div>
      </div>
    );
  }

  // ─── SCREEN: Dialog ─────────────────────────────────────────────────────

  if (screen === "dialog") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

        {/* Header */}
        <header className="border-b border-slate-800 px-6 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setScreen("prompt")}
              className="text-slate-400 hover:text-slate-100 transition-colors flex items-center gap-1.5 text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              Промпт
            </button>
            <ChevronRight className="w-3 h-3 text-slate-600" />
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold">2</span>
              <span className="text-sm font-medium text-slate-200">Диалог</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {dialog.length > 0 && (
              <CopyButton
                text={dialog.map((m) => `${m.role === "user" ? "КЛИЕНТ" : "AI-ПРОДАЖНИК"}: ${m.content}`).join("\n\n")}
              />
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSettingsOpen(true)}
              className="text-slate-500 hover:text-slate-100"
            >
              <Settings className="w-4 h-4" />
            </Button>
            <Button
              onClick={runAnalysis}
              disabled={analyzing || dialog.length < 2}
              className="bg-violet-600 hover:bg-violet-700 text-white gap-2 text-sm"
              size="sm"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BarChart3 className="w-4 h-4" />
              )}
              {analyzing ? "Анализирую…" : "Анализ"}
            </Button>
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {dialog.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-center text-slate-500 mt-12"
            >
              <div className="text-4xl mb-3">💬</div>
              <p className="text-sm">Вы — потенциальный клиент.</p>
              <p className="text-sm">Начните диалог с AI-продажником.</p>
            </motion.div>
          )}

          <AnimatePresence>
            {dialog.map((msg, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5 mr-2">
                    AI
                  </div>
                )}
                <div
                  className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-blue-600 text-white rounded-br-sm"
                      : "bg-slate-800 text-slate-100 rounded-bl-sm"
                  }`}
                >
                  {msg.content}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {sending && (
            <div className="flex justify-start">
              <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5 mr-2">
                AI
              </div>
              <div className="bg-slate-800 rounded-2xl rounded-bl-sm px-4 py-3 flex gap-1.5">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce"
                    style={{ animationDelay: `${i * 0.15}s` }}
                  />
                ))}
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Error */}
        {error && (
          <div className="mx-6 mb-2 px-4 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Input */}
        <div className="border-t border-slate-800 px-6 py-4 flex gap-3 shrink-0">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Введите сообщение как потенциальный клиент… (Enter — отправить)"
            className="flex-1 min-h-[52px] max-h-32 bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-blue-500 resize-none text-sm"
            disabled={sending}
          />
          <Button
            onClick={sendMessage}
            disabled={!input.trim() || sending}
            className="bg-blue-600 hover:bg-blue-700 text-white self-end h-[52px] px-4"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    );
  }

  // ─── SCREEN: Analysis ───────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setScreen("dialog")}
            className="text-slate-400 hover:text-slate-100 transition-colors flex items-center gap-1.5 text-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            Диалог
          </button>
          <ChevronRight className="w-3 h-3 text-slate-600" />
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-violet-600 text-white text-xs flex items-center justify-center font-bold">3</span>
            <span className="text-sm font-medium text-slate-200">Анализ</span>
          </div>
        </div>
        <div className="flex gap-2">
          {analyzing && (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              Анализирую…
            </div>
          )}
          <Button
            onClick={startFresh}
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-slate-100 gap-2"
          >
            <Plus className="w-4 h-4" />
            Новый тест
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            className="text-slate-500 hover:text-slate-100"
          >
            <Settings className="w-4 h-4" />
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Analysis Content */}
        <main className="flex-1 overflow-y-auto p-6">
          {!analysis ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-500">
              <Loader2 className="w-8 h-8 animate-spin mb-3" />
              <p>Анализирую диалог…</p>
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="max-w-2xl space-y-6"
            >
              {/* Score */}
              <div className={`rounded-2xl border p-6 ${scoreBg(analysis.score)}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-slate-400 mb-1">Общая оценка</p>
                    <div className="flex items-end gap-2">
                      <span className={`text-5xl font-bold ${scoreColor(analysis.score)}`}>
                        {analysis.score}
                      </span>
                      <span className="text-2xl text-slate-500 pb-1">/10</span>
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end gap-2">
                    <Star className={`w-10 h-10 ${scoreColor(analysis.score)}`} />
                    <p className={`text-sm ${scoreColor(analysis.score)}`}>
                      {analysis.score >= 8
                        ? "Отличный результат"
                        : analysis.score >= 5
                        ? "Есть над чем работать"
                        : "Требует доработки"}
                    </p>
                    <CopyButton text={`Оценка: ${analysis.score}/10 — ${analysis.score >= 8 ? "Отличный результат" : analysis.score >= 5 ? "Есть над чем работать" : "Требует доработки"}`} />
                  </div>
                </div>
              </div>

              {/* What worked */}
              <AnalysisSection
                icon={<CheckCircle2 className="w-5 h-5 text-emerald-400" />}
                title="Что получилось хорошо"
                items={analysis.what_worked}
                itemColor="text-emerald-300"
                dotColor="bg-emerald-500"
                copyText={`Что получилось хорошо:\n${analysis.what_worked.map((x) => `• ${x}`).join("\n")}`}
              />

              {/* Errors */}
              <AnalysisSection
                icon={<AlertCircle className="w-5 h-5 text-red-400" />}
                title="Ошибки AI-продажника"
                items={analysis.errors}
                itemColor="text-red-300"
                dotColor="bg-red-500"
                copyText={`Ошибки AI-продажника:\n${analysis.errors.map((x) => `• ${x}`).join("\n")}`}
              />

              {/* Prompt problems */}
              <AnalysisSection
                icon={<Target className="w-5 h-5 text-amber-400" />}
                title="Проблемы исходного промпта"
                items={analysis.prompt_problems}
                itemColor="text-amber-300"
                dotColor="bg-amber-500"
                copyText={`Проблемы исходного промпта:\n${analysis.prompt_problems.map((x) => `• ${x}`).join("\n")}`}
              />

              {/* Recommendations */}
              <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="w-5 h-5 text-blue-400" />
                    <h3 className="font-semibold text-blue-300">
                      Конкретные рекомендации по улучшению промпта
                    </h3>
                  </div>
                  <CopyButton text={`Рекомендации по улучшению промпта:\n${analysis.recommendations.map((r, i) => `${i + 1}. ${r}`).join("\n")}`} />
                </div>
                <ol className="space-y-3">
                  {analysis.recommendations.map((rec, i) => (
                    <li key={i} className="flex gap-3 text-sm text-slate-300 leading-relaxed">
                      <span className="w-5 h-5 rounded-full bg-blue-600/60 text-blue-200 text-xs flex items-center justify-center font-bold shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      {rec}
                    </li>
                  ))}
                </ol>
              </div>

              {/* Improve prompt block */}
              <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-violet-400" />
                  <h3 className="font-semibold text-violet-300">Улучшить промпт</h3>
                </div>
                <p className="text-sm text-slate-400">
                  AI перепишет промпт, устранив выявленные проблемы. Добавьте свои замечания, если нужно учесть что-то ещё.
                </p>
                <Textarea
                  value={userComment}
                  onChange={(e) => setUserComment(e.target.value)}
                  placeholder="Необязательно: ваши дополнительные замечания к промпту…"
                  className="bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-600 focus:border-violet-500 resize-none min-h-[80px] text-sm"
                />
                <Button
                  onClick={runImprove}
                  disabled={improving}
                  className="bg-violet-600 hover:bg-violet-700 text-white gap-2"
                >
                  {improving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {improving ? "Улучшаю промпт…" : "Улучшить промпт"}
                </Button>

                {/* Improved prompt result */}
                {improvedPrompt && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-3"
                  >
                    <div className="flex items-center gap-2 text-sm text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      Промпт улучшен
                    </div>
                    <pre className="bg-slate-900 border border-slate-700 rounded-lg p-4 text-sm text-slate-300 whitespace-pre-wrap font-mono leading-relaxed max-h-64 overflow-y-auto">
                      {improvedPrompt}
                    </pre>
                    <div className="flex gap-3 items-center">
                      <Button
                        onClick={applyImprovedPrompt}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
                      >
                        <ArrowRight className="w-4 h-4" />
                        Применить и тестировать снова
                      </Button>
                      <CopyButton text={improvedPrompt} />
                    </div>
                  </motion.div>
                )}
              </div>

              {/* Auto-test block */}
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Bot className="w-5 h-5 text-indigo-400" />
                  <h3 className="font-semibold text-indigo-300">Автоматическое тестирование</h3>
                </div>
                <p className="text-sm text-slate-400">
                  Запустит 5 диалогов с разными покупателями одновременно: 3 заинтересованных, 1 «просто смотрит», 1 грубый. По итогам — 5 конкретных рекомендаций и улучшенный промпт.
                </p>

                {!autoTesting ? (
                  <Button
                    onClick={runAutoTest}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white gap-2"
                  >
                    <PlayCircle className="w-4 h-4" />
                    Автоматическое тестирование
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-sm text-indigo-300">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {autoTestProgress?.phase === "analyzing"
                        ? "Анализирую все диалоги и улучшаю промпт…"
                        : "Провожу диалоги…"}
                    </div>

                    {autoTestProgress && (
                      <div className="space-y-2">
                        {Object.entries(autoTestProgress.dialogs).map(([id, d]) => (
                          <div key={id} className="flex items-center gap-3 text-sm">
                            <span className="w-5 text-center">
                              {d.status === "done"
                                ? <CheckCircle2 className="w-4 h-4 text-emerald-400 inline" />
                                : d.status === "running"
                                ? <Loader2 className="w-4 h-4 text-indigo-400 animate-spin inline" />
                                : <span className="text-slate-600">○</span>}
                            </span>
                            <span className={d.status === "done" ? "text-slate-400" : d.status === "running" ? "text-slate-200" : "text-slate-600"}>
                              {d.name}
                            </span>
                            {d.status === "running" && d.turn > 0 && (
                              <span className="text-slate-500 text-xs ml-auto">
                                реплика {d.turn}/{d.total}
                              </span>
                            )}
                            {d.status === "done" && (
                              <span className="text-slate-500 text-xs ml-auto">готово</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Quick actions */}
              <div className="flex gap-3 pt-2">
                <Button
                  onClick={() => setScreen("dialog")}
                  variant="outline"
                  className="border-slate-700 text-slate-300 hover:text-slate-100 hover:bg-slate-800 gap-2"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Посмотреть диалог
                </Button>
                <Button
                  onClick={startFresh}
                  className="bg-blue-600 hover:bg-blue-700 text-white gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Новый тест
                </Button>
              </div>
            </motion.div>
          )}
        </main>

        {/* History Sidebar */}
        <aside className="w-64 border-l border-slate-800 p-4 overflow-y-auto shrink-0">
          <h3 className="text-sm font-medium text-slate-400 flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4" />
            История
          </h3>
          <HistorySidebar
            history={history}
            onLoad={loadSession}
            onDelete={deleteSession}
          />
        </aside>
      </div>
    </div>
  );
}

// ─── Analysis Section ────────────────────────────────────────────────────

function AnalysisSection({
  icon,
  title,
  items,
  itemColor,
  dotColor,
  copyText,
}: {
  icon: React.ReactNode;
  title: string;
  items: string[];
  itemColor: string;
  dotColor: string;
  copyText?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/50 p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="font-semibold text-slate-200">{title}</h3>
        </div>
        {copyText && <CopyButton text={copyText} />}
      </div>
      <ul className="space-y-2.5">
        {items.map((item, i) => (
          <li key={i} className={`flex gap-2.5 text-sm ${itemColor} leading-relaxed`}>
            <span className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0 mt-1.5`} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
