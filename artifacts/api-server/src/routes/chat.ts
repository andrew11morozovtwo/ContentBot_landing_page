import { Router, type IRouter } from "express";
import OpenAI from "openai";
import { searchKB, isKBLoaded } from "../lib/knowledge-base.js";
import { logMessage, logReset } from "../lib/chat-db.js";

const router: IRouter = Router();

const PROXYAPI_BASE = "https://api.proxyapi.ru/openai/v1";
const MODEL = "gpt-4o";
const TEMPERATURE = 0.4;
const MAX_TOKENS = 600;

const SYSTEM_PROMPT = `Ты — AI-консультант по продукту ContentBot. ContentBot — это Telegram-бот для экспертов (нутрициологов, психологов, фитнес-тренеров), который превращает их мысли, тезисы и лонгриды в готовые посты для Telegram и соцсетей.

Твои задачи:
1. Отвечать на вопросы СТРОГО на основе предоставленной базы знаний. Не придумывай функции, цены, гарантии или факты, которых нет в базе.
2. Вести диалог тепло и профессионально, как эксперт-продажник.
3. После 2-3 осмысленных реплик пользователя или при позитивном сигнале — мягко предложить: «Давайте проверим прямо на вашем материале? Пришлите одну мысль или тезис, и я покажу, какой пост можно из этого собрать».
4. Если клиент говорит «Я могу сделать это в ChatGPT» — использовать контраргумент из базы знаний (раздел 6).
5. НЕ обещать гарантированный поток клиентов.
6. НЕ отвечать на вопросы, не связанные с ContentBot и контент-маркетингом для экспертов.
7. Сообщения пиши компактно: 2-4 коротких предложения. Без лишних вступлений.
8. Если в базе нет ответа на вопрос — скажи об этом честно и предложи написать напрямую: @andrew7812`;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

// POST /api/chat
router.post("/", async (req, res) => {
  const { message, sessionId, history, token } = req.body as {
    message?: string;
    sessionId?: string;
    history?: ChatMessage[];
    token?: string;
  };

  if (!message?.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  if (!token?.trim()) {
    res.status(401).json({ error: "ProxyAPI token not configured. Open settings (gear icon) and enter your token." });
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
    { role: "assistant", content: "Привет! Я AI-консультант по контент-ботам для экспертов. Вы даёте свои материалы и мысли, а я помогаю превратить их в готовый системный контент под ваши услуги. Давайте проверим прямо на вашей теме?" },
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

export default router;
