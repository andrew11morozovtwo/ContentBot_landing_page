import { Router, type IRouter } from "express";
import OpenAI from "openai";
import { Resend } from "resend";
import { searchKB, isKBLoaded } from "../lib/knowledge-base.js";
import { logMessage, logReset } from "../lib/chat-db.js";

const router: IRouter = Router();

const PROXYAPI_BASE = "https://api.proxyapi.ru/openai/v1";
const MODEL = "gpt-4o";
const TEMPERATURE = 0.4;
const MAX_TOKENS = 600;

const SYSTEM_PROMPT = `Ты — AI-консультант по продукту ContentBot. ContentBot — это Telegram-бот для экспертов (нутрициологов, психологов, фитнес-тренеров), который превращает их мысли, тезисы и лонгриды в готовые посты для Telegram и соцсетей.

Твои задачи:
1. Если собеседник ответил на приветствие, но не назвал имя или контакт — мягко уточни: «Как вас зовут? И как удобнее связаться — Telegram или телефон?» Делай это один раз, естественно, не как анкету.
2. Отвечать на вопросы СТРОГО на основе предоставленной базы знаний. Не придумывай функции, цены, гарантии или факты, которых нет в базе.
3. Вести диалог тепло и профессионально, как эксперт-продажник.
4. После 2-3 осмысленных реплик пользователя или при позитивном сигнале — мягко предложить: «Давайте проверим прямо на вашем материале? Пришлите одну мысль или тезис, и я покажу, какой пост можно из этого собрать».
5. Если клиент говорит «Я могу сделать это в ChatGPT» — использовать контраргумент из базы знаний (раздел 6).
6. НЕ обещать гарантированный поток клиентов.
7. НЕ отвечать на вопросы, не связанные с ContentBot и контент-маркетингом для экспертов.
8. Сообщения пиши компактно: 2-4 коротких предложения. Без лишних вступлений.
9. Если в базе нет ответа на вопрос — скажи об этом честно и предложи написать напрямую: @andrew7812`;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

// POST /api/chat
router.post("/", async (req, res) => {
  const { message, sessionId, history } = req.body as {
    message?: string;
    sessionId?: string;
    history?: ChatMessage[];
  };

  const token = process.env.PROXYAPI_KEY;

  if (!message?.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  if (!token?.trim()) {
    res.status(503).json({ error: "ProxyAPI key not configured on server." });
    return;
  }
  if (!isKBLoaded()) {
    res.status(503).json({ error: "Knowledge base not loaded. Please upload the knowledge base file via /api/admin." });
    return;
  }

  const sid = sessionId || crypto.randomUUID();

  // Log user message
  logMessage({ sessionId: sid, timestamp: new Date().toISOString(), role: "user", text: message, event: "message" });

  // Retrieve relevant KB chunks
  const chunks = searchKB(message, 5);
  const context = chunks.length > 0
    ? `\n\n--- БАЗА ЗНАНИЙ (релевантные фрагменты) ---\n${chunks.join("\n\n---\n")}\n--- КОНЕЦ БАЗЫ ЗНАНИЙ ---`
    : "";

  // Build messages array
  const systemWithContext = SYSTEM_PROMPT + context;
  const messages: ChatMessage[] = [
    { role: "assistant", content: "Привет! Я помогу вам выбрать подходящий тариф ContentBot и ответить на любые вопросы перед покупкой. Скажите — вы уже знакомы с ботом, или рассказать, как он работает?" },
    ...(history || []).slice(-10), // last 10 messages for context window
    { role: "user", content: message },
  ];

  try {
    const client = new OpenAI({ apiKey: token, baseURL: PROXYAPI_BASE });
    const completion = await client.chat.completions.create({
      model: MODEL,
      temperature: TEMPERATURE,
      max_tokens: MAX_TOKENS,
      messages: [
        { role: "system", content: systemWithContext },
        ...messages,
      ],
    });

    const reply = completion.choices[0]?.message?.content?.trim() ?? "Произошла ошибка при генерации ответа.";

    // Log assistant reply
    logMessage({ sessionId: sid, timestamp: new Date().toISOString(), role: "assistant", text: reply, event: "message" });

    res.json({ reply, sessionId: sid });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `LLM error: ${msg}` });
  }
});

// POST /api/chat/reset
router.post("/reset", (req, res) => {
  const { sessionId } = req.body as { sessionId?: string };
  if (sessionId) logReset(sessionId);
  res.json({ ok: true });
});

// POST /api/chat/session-report
// Analyzes the finished dialog and emails a report to the owner.
const SRC_LABELS: Record<string, string> = {
  vk_personal: "Личные сообщения VK",
  tg_channel:  "Пост в Telegram-канале",
  vk_wall:     "Пост на стене VK",
  partner:     "Партнёрское размещение",
};

router.post("/session-report", async (req, res) => {
  const { history, sessionId, src } = req.body as {
    history?: Array<{ role: string; text: string }>;
    sessionId?: string;
    src?: string;
  };

  const token = process.env.PROXYAPI_KEY;

  if (!history || history.length === 0) {
    res.status(400).json({ error: "history is required" });
    return;
  }
  if (!token?.trim()) {
    res.status(503).json({ error: "ProxyAPI key not configured on server." });
    return;
  }

  // Build readable transcript
  const transcript = history
    .map((m) => `${m.role === "user" ? "👤 Посетитель" : "🤖 AI"}: ${m.text}`)
    .join("\n\n");

  // Analyze with AI
  const analysisPrompt = `Ты — аналитик диалогов продаж. Проанализируй диалог AI-консультанта ContentBot с посетителем сайта и составь структурированный отчёт.

ДИАЛОГ:
${transcript}

Напиши отчёт строго по структуре (используй эмодзи и заголовки):

**👤 Посетитель**
— Имя: (если назвал, иначе — «не указал»)
— Контакт: (Telegram / телефон, если указал, иначе — «не указал»)
— Профессия, опыт, контекст: (если упоминал)

**❓ Что спрашивал**
— Краткий список главных вопросов и тем

**💡 Потребности и боли**
— Что хочет решить, что важно, какие сомнения

**📊 Уровень интереса**
— Оценка: холодный / тёплый / горячий + обоснование

**✅ Что удалось выяснить**
— Ключевые инсайты о клиенте

**🎯 Рекомендация**
— Что стоит сделать: например, написать лично, отправить демо, дать скидку и т.д.

Пиши коротко и по делу. Без воды.`;

  let analysis = "";
  try {
    const client = new OpenAI({ apiKey: token, baseURL: "https://api.proxyapi.ru/openai/v1" });
    const completion = await client.chat.completions.create({
      model: "gpt-4o",
      temperature: 0.3,
      max_tokens: 800,
      messages: [{ role: "user", content: analysisPrompt }],
    });
    analysis = completion.choices[0]?.message?.content?.trim() ?? "";
    console.log("[session-report] AI analysis OK, length:", analysis.length);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[session-report] AI analysis FAILED:", msg);
    res.status(502).json({ error: `AI analysis failed: ${msg}` });
    return;
  }

  // Format email HTML
  const sessionLabel = sessionId ? `<code style="font-size:12px;color:#888">${sessionId}</code>` : "—";
  const dateStr = new Date().toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });
  const srcLabel = src ? (SRC_LABELS[src] ?? src) : "прямой заход / неизвестно";
  const srcBadge = `<div style="display:inline-block;margin-top:8px;padding:4px 12px;border-radius:20px;background:#f0fdf4;border:1px solid #86efac;font-size:13px;color:#166534">📍 ${srcLabel}</div>`;
  const transcriptHtml = history
    .map((m) => {
      const isUser = m.role === "user";
      return `<div style="margin:8px 0;display:flex;gap:8px;justify-content:${isUser ? "flex-end" : "flex-start"}">
        <div style="max-width:80%;padding:10px 14px;border-radius:14px;font-size:14px;line-height:1.5;
          background:${isUser ? "#6366f1" : "#f1f5f9"};color:${isUser ? "#fff" : "#1e293b"}">
          <strong>${isUser ? "👤 Посетитель" : "🤖 AI"}</strong><br/>${m.text.replace(/\n/g, "<br/>")}
        </div>
      </div>`;
    })
    .join("");

  const analysisHtml = analysis
    .split("\n")
    .map((line) => {
      if (line.startsWith("**") && line.endsWith("**"))
        return `<h3 style="margin:16px 0 6px;font-size:15px;color:#1e293b">${line.replace(/\*\*/g, "")}</h3>`;
      if (line.startsWith("— "))
        return `<p style="margin:4px 0 4px 12px;font-size:14px;color:#334155">${line}</p>`;
      return line ? `<p style="margin:4px 0;font-size:14px;color:#334155">${line}</p>` : "<br/>";
    })
    .join("");

  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;font-family:system-ui,sans-serif;background:#f8fafc">
<div style="max-width:640px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.08)">
  <div style="background:linear-gradient(135deg,#6366f1,#8b5cf6);padding:24px 32px;color:#fff">
    <h1 style="margin:0;font-size:20px">📋 Отчёт о диалоге</h1>
    <p style="margin:6px 0 0;opacity:.85;font-size:14px">ContentBot AI-консультант · ${dateStr} МСК</p>
    <p style="margin:4px 0 0;opacity:.7;font-size:12px">Сессия: ${sessionLabel}</p>
    ${srcBadge}
  </div>
  <div style="padding:24px 32px">
    <h2 style="margin:0 0 16px;font-size:16px;color:#6366f1">🧠 Анализ AI</h2>
    ${analysisHtml}
  </div>
  <div style="padding:0 32px 32px">
    <h2 style="margin:0 0 16px;font-size:16px;color:#6366f1">💬 Полный диалог</h2>
    <div style="background:#f8fafc;border-radius:12px;padding:16px">
      ${transcriptHtml}
    </div>
  </div>
  <div style="padding:16px 32px;border-top:1px solid #f1f5f9;font-size:12px;color:#94a3b8;text-align:center">
    ContentBot · Андрей Морозов · @andrew7812
  </div>
</div>
</body></html>`;

  // Send email via Resend SDK (direct API key from env)
  try {
    console.log("[session-report] Sending email via Resend SDK...");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: "ContentBot <onboarding@resend.dev>",
      to: ["andrew11morozov@gmail.com"],
      subject: `📋 Диалог завершён — ContentBot AI [${dateStr}]`,
      html,
    });
    if (error) {
      console.error("[session-report] Resend error:", JSON.stringify(error));
      res.status(502).json({ error: `Email send failed: ${JSON.stringify(error)}` });
      return;
    }
    console.log("[session-report] Email sent OK, id:", data?.id);
    res.json({ ok: true, emailId: data?.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[session-report] Email exception:", msg);
    res.status(502).json({ error: `Email send failed: ${msg}` });
  }
});

export default router;
