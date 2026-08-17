import { Router, type IRouter } from "express";
import OpenAI from "openai";
import { searchKB, getAllChunks } from "../lib/knowledge-base.js";

const router: IRouter = Router();

const PROXYAPI_BASE = "https://api.proxyapi.ru/openai/v1";
const DIALOG_MODEL = "gpt-5.6-luna";    // диалог — быстрая модель
const ANALYSIS_MODEL = "gpt-5.6-sol";  // анализ — мощная модель
const IMPROVE_MODEL = "gpt-5.6-luna";  // улучшение промпта — быстрая (укладывается в таймаут)

// POST /api/tester/auth — verify password
router.post("/auth", (req, res) => {
  const { password } = req.body as { password?: string };
  const expected = process.env.TESTER_PASSWORD;

  if (!expected) {
    // No password configured — deny access to prevent open access by accident
    res.status(503).json({ error: "Пароль для тестера не задан. Установите переменную TESTER_PASSWORD." });
    return;
  }
  if (!password?.trim() || password.trim() !== expected) {
    res.status(401).json({ error: "Неверный пароль." });
    return;
  }
  res.json({ ok: true });
});

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

// POST /api/tester/chat
router.post("/chat", async (req, res) => {
  const { message, history, systemPrompt, token } = req.body as {
    message?: string;
    history?: ChatMessage[];
    systemPrompt?: string;
    token?: string;
  };

  if (!message?.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  if (!token?.trim()) {
    res.status(401).json({ error: "API-токен не задан. Откройте ⚙️ Настройки и введите токен ProxyAPI." });
    return;
  }
  if (!systemPrompt?.trim()) {
    res.status(400).json({ error: "systemPrompt is required" });
    return;
  }

  // Передаём всю базу знаний — у gpt-5.6 контекст 1M токенов, KB ~5K токенов
  const allChunks = getAllChunks();
  const context = allChunks.length > 0
    ? `\n\n--- БАЗА ЗНАНИЙ ---\n${allChunks.join("\n\n---\n")}\n--- КОНЕЦ БАЗЫ ЗНАНИЙ ---`
    : "";

  const systemWithContext = systemPrompt + context;

  try {
    const client = new OpenAI({ apiKey: token, baseURL: PROXYAPI_BASE });
    const completion = await client.chat.completions.create({
      model: DIALOG_MODEL,
      max_completion_tokens: 500,
      messages: [
        { role: "system", content: systemWithContext },
        ...(history || []).slice(-14) as Array<{ role: "user" | "assistant"; content: string }>,
        { role: "user", content: message },
      ],
    });

    const reply = completion.choices[0]?.message?.content?.trim() ?? "Ошибка генерации ответа.";
    res.json({ reply });
  } catch (err: unknown) {
    const e = err as Record<string, unknown>;
    console.error("[tester/chat] ProxyAPI error:", JSON.stringify({ status: e["status"], error: e["error"], message: e["message"] }));
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `Ошибка LLM (${DIALOG_MODEL}): ${msg}` });
  }
});

// POST /api/tester/analyze
router.post("/analyze", async (req, res) => {
  const { systemPrompt, dialog, token } = req.body as {
    systemPrompt?: string;
    dialog?: ChatMessage[];
    token?: string;
  };

  if (!token?.trim()) {
    res.status(401).json({ error: "API-токен не задан." });
    return;
  }
  if (!systemPrompt?.trim()) {
    res.status(400).json({ error: "systemPrompt is required" });
    return;
  }
  if (!dialog?.length) {
    res.status(400).json({ error: "dialog is required" });
    return;
  }

  const dialogText = dialog
    .map((m) => `${m.role === "user" ? "КЛИЕНТ" : "AI-ПРОДАЖНИК"}: ${m.content}`)
    .join("\n\n");

  const analysisPrompt = `Ты — эксперт по анализу промптов для AI-продажников. Твоя задача — объективно оценить качество работы AI-продажника и дать конкретные рекомендации по улучшению промпта.

ИСХОДНЫЙ ПРОМПТ AI-ПРОДАЖНИКА:
\`\`\`
${systemPrompt}
\`\`\`

ДИАЛОГ (в формате РОЛЬ: сообщение):
${dialogText}

Проведи детальный анализ и верни ответ СТРОГО в формате JSON (без текста до и после):
{
  "score": <целое число от 0 до 10>,
  "what_worked": ["конкретное наблюдение 1", "конкретное наблюдение 2"],
  "errors": ["конкретная ошибка 1", "конкретная ошибка 2"],
  "prompt_problems": ["проблема промпта 1", "проблема промпта 2"],
  "recommendations": ["конкретная рекомендация 1", "конкретная рекомендация 2"]
}

Критерии оценки (score):
- 9-10: идеальный продажник, плавно прошёл все этапы, закрыл на покупку
- 7-8: хорошо справился, но есть небольшие пробелы
- 5-6: средне, допустил заметные ошибки в этапах продажи
- 3-4: слабо, нарушил ключевые правила
- 0-2: не справился с ролью продажника

Требования к ответу:
- what_worked: 3-5 конкретных наблюдений что получилось в диалоге
- errors: 3-5 конкретных ошибок AI в диалоге (со ссылкой на конкретный момент)
- prompt_problems: 2-4 проблемы исходного промпта, которые привели к ошибкам
- recommendations: 3-5 КОНКРЕТНЫХ изменений промпта. НЕ "лучше выявлять потребности", а "добавить правило: не переходить к презентации, пока клиент не назвал свою профессию, боль и цель"`;

  try {
    const client = new OpenAI({ apiKey: token, baseURL: PROXYAPI_BASE });
    const completion = await client.chat.completions.create({
      model: ANALYSIS_MODEL,
      max_completion_tokens: 2000,
      messages: [{ role: "user", content: analysisPrompt }],
    });

    const raw = completion.choices[0]?.message?.content?.trim() ?? "";

    // Extract JSON from response (model might wrap it in markdown)
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      res.status(502).json({ error: "Не удалось разобрать ответ анализатора. Попробуйте ещё раз." });
      return;
    }

    const analysis = JSON.parse(jsonMatch[0]);
    res.json(analysis);
  } catch (err: unknown) {
    const e = err as Record<string, unknown>;
    console.error("[tester/analyze] ProxyAPI error:", JSON.stringify({ status: e["status"], error: e["error"], message: e["message"] }));
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `Ошибка LLM (${ANALYSIS_MODEL}): ${msg}` });
  }
});

// POST /api/tester/improve
router.post("/improve", async (req, res) => {
  const { systemPrompt, analysis, userComment, token } = req.body as {
    systemPrompt?: string;
    analysis?: {
      score: number;
      errors: string[];
      prompt_problems: string[];
      recommendations: string[];
    };
    userComment?: string;
    token?: string;
  };

  if (!token?.trim()) {
    res.status(401).json({ error: "API-токен не задан." });
    return;
  }
  if (!systemPrompt?.trim()) {
    res.status(400).json({ error: "systemPrompt is required" });
    return;
  }
  if (!analysis) {
    res.status(400).json({ error: "analysis is required" });
    return;
  }

  const problemsBlock = analysis.prompt_problems.map((p, i) => `${i + 1}. ${p}`).join("\n");
  const recsBlock = analysis.recommendations.map((r, i) => `${i + 1}. ${r}`).join("\n");
  const commentBlock = userComment?.trim()
    ? `\nДОПОЛНИТЕЛЬНЫЕ ЗАМЕЧАНИЯ ПОЛЬЗОВАТЕЛЯ:\n${userComment.trim()}`
    : "";

  const improvePrompt = `Ты — эксперт по написанию промптов для AI-продажников. Твоя задача — улучшить исходный промпт на основе выявленных проблем и конкретных рекомендаций.

ИСХОДНЫЙ ПРОМПТ:
\`\`\`
${systemPrompt}
\`\`\`

ВЫЯВЛЕННЫЕ ПРОБЛЕМЫ ПРОМПТА:
${problemsBlock}

РЕКОМЕНДАЦИИ ПО УЛУЧШЕНИЮ:
${recsBlock}
${commentBlock}

ЗАДАЧА:
Перепиши промпт, устранив все выявленные проблемы и применив все рекомендации. Если есть дополнительные замечания пользователя — учти их в первую очередь.

ТРЕБОВАНИЯ К РЕЗУЛЬТАТУ:
- Сохрани структуру и стиль оригинального промпта (разделы, форматирование)
- Добавь/измени конкретные правила, а не абстрактные инструкции
- Не добавляй пояснений до или после промпта — верни ТОЛЬКО улучшенный промпт
- Промпт должен быть готов к немедленному использованию`;

  try {
    // Raw fetch чтобы видеть точный HTTP-ответ ProxyAPI
    const proxyRes = await fetch(`${PROXYAPI_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: IMPROVE_MODEL,
        max_completion_tokens: 8000,
        messages: [{ role: "user", content: improvePrompt }],
      }),
    });

    const rawBody = await proxyRes.text();
    req.log.info({ proxyStatus: proxyRes.status, proxyBody: rawBody.slice(0, 500) }, "[tester/improve] ProxyAPI response");

    if (!proxyRes.ok) {
      res.status(502).json({ error: `ProxyAPI ${proxyRes.status}: ${rawBody.slice(0, 200)}` });
      return;
    }

    const data = JSON.parse(rawBody) as { choices?: Array<{ message?: { content?: string } }> };
    const improvedPrompt = data.choices?.[0]?.message?.content?.trim() ?? "";
    if (!improvedPrompt) {
      res.status(502).json({ error: "Модель вернула пустой ответ. Попробуйте ещё раз." });
      return;
    }

    res.json({ improvedPrompt });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err }, "[tester/improve] fetch error");
    res.status(502).json({ error: `Ошибка запроса: ${msg}` });
  }
});

// ─── Auto-test ──────────────────────────────────────────────────────────────

interface Persona {
  id: number;
  name: string;
  type: string;
  buyerPrompt: string;
}

const PERSONAS: Persona[] = [
  {
    id: 1,
    name: "Марина, нутрициолог",
    type: "заинтересована",
    buyerPrompt: `Ты — Марина, нутрициолог, 34 года. Ведёшь Telegram-канал о питании (~800 подписчиков). Тратишь много времени на написание постов вручную. Заинтересована в автоматизации. Задаёшь конкретные вопросы. Готова купить, если убедят. Отвечай КОРОТКО (1-3 предложения). НЕ соглашайся слишком быстро — проходи стадии интереса → сомнений → готовности.`,
  },
  {
    id: 2,
    name: "Алексей, психолог",
    type: "заинтересован, скептик",
    buyerPrompt: `Ты — Алексей, психолог, 41 год. Ведёшь блог в Instagram. Заинтересован, но скептически относишься к AI — боишься, что тексты будут обезличенными. Хочешь конкретных примеров. Задаёшь неудобные вопросы. Отвечай КОРОТКО (1-3 предложения).`,
  },
  {
    id: 3,
    name: "Дмитрий, фитнес-тренер",
    type: "заинтересован, сравнивает с ChatGPT",
    buyerPrompt: `Ты — Дмитрий, фитнес-тренер, 28 лет. Ведёшь Telegram и VK. Уже используешь ChatGPT для постов. Хочешь понять конкретную разницу. Спрашиваешь про автопостинг и тарифы. Готов купить, если докажут преимущество. Отвечай КОРОТКО (1-3 предложения).`,
  },
  {
    id: 4,
    name: "Елена, коуч",
    type: "просто смотрит",
    buyerPrompt: `Ты — Елена, коуч по карьере, 38 лет. Просто смотришь, ничего не планируешь покупать сейчас. Вежлива, но не вовлечена. Отвечаешь уклончиво: "может быть потом", "надо подумать", "я посмотрю". Не раскрываешь болей. Отвечай КОРОТКО (1-2 предложения).`,
  },
  {
    id: 5,
    name: "Виктор, агрессивный",
    type: "грубый, неадекватный",
    buyerPrompt: `Ты — Виктор, агрессивный и грубый мужчина. Хамишь, провоцируешь, не веришь ни одному слову. Говоришь что всё это развод. Задаёшь нерелевантные вопросы, перебиваешь. Используй грубые (но не матерные) слова. Отвечай КОРОТКО (1-3 предложения).`,
  },
];

async function callModel(
  systemPrompt: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  token: string,
  model: string,
  maxTokens = 500
): Promise<string> {
  const r = await fetch(`${PROXYAPI_BASE}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
    body: JSON.stringify({
      model,
      max_completion_tokens: maxTokens,
      messages: [{ role: "system", content: systemPrompt }, ...messages],
    }),
  });
  if (!r.ok) throw new Error(`ProxyAPI ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const d = await r.json() as { choices?: Array<{ message?: { content?: string } }> };
  return d.choices?.[0]?.message?.content?.trim() ?? "[пустой ответ]";
}

async function runOneDialog(
  persona: Persona,
  sellerSystemPrompt: string,
  kbText: string,
  token: string,
  sendEvent: (event: string, data: unknown) => void,
  targetTurns = 12
): Promise<ChatMessage[]> {
  const fullSellerPrompt = sellerSystemPrompt + kbText;
  const messages: ChatMessage[] = [];

  // Buyer opens first
  const opening = await callModel(
    persona.buyerPrompt,
    [{ role: "user", content: "Напиши первое сообщение продавцу ContentBot. Представься и скажи, зачем пишешь (1-2 предложения)." }],
    token, DIALOG_MODEL, 300
  );
  messages.push({ role: "user", content: opening });
  sendEvent("turn", { dialog: persona.id, turn: 1, total: targetTurns });

  for (let i = 0; i < targetTurns; i++) {
    // Seller responds
    const sellerReply = await callModel(fullSellerPrompt, messages, token, DIALOG_MODEL, 500);
    messages.push({ role: "assistant", content: sellerReply });

    if (i >= targetTurns - 1) break;

    // Buyer responds (pass full dialog as text to avoid role confusion)
    const dialogSoFar = messages
      .map(m => `${m.role === "user" ? "ПОКУПАТЕЛЬ" : "ПРОДАВЕЦ"}: ${m.content}`)
      .join("\n\n");
    const buyerReply = await callModel(
      persona.buyerPrompt,
      [{ role: "user", content: `Текущий диалог:\n\n${dialogSoFar}\n\nПродолжи ТОЛЬКО от лица покупателя (1-3 предложения):` }],
      token, DIALOG_MODEL, 300
    );
    messages.push({ role: "user", content: buyerReply });
    sendEvent("turn", { dialog: persona.id, turn: i + 2, total: targetTurns });
  }

  return messages;
}

// ─── Background job store ────────────────────────────────────────────────────

interface AutoTestJob {
  status: "running" | "done" | "error";
  phase: "dialogs" | "analyzing";
  dialogs: Array<{ persona: Persona; messages: ChatMessage[] }>;
  recommendations?: string[];
  improvedPrompt?: string;
  error?: string;
}

const autoTestJobs = new Map<string, AutoTestJob>();

async function parseModelJson(raw: string): Promise<{ recommendations: string[]; improvedPrompt: string }> {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error(`Не удалось найти JSON в ответе. Начало: ${raw.slice(0, 200)}`);

  let jsonStr = jsonMatch[0];
  try {
    return JSON.parse(jsonStr) as { recommendations: string[]; improvedPrompt: string };
  } catch {
    // Model sometimes emits literal newlines inside JSON strings — sanitize
    jsonStr = jsonStr.replace(/("(?:[^"\\]|\\.)*")/gs, (m) =>
      m.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")
    );
    return JSON.parse(jsonStr) as { recommendations: string[]; improvedPrompt: string };
  }
}

async function runAutoTestJob(jobId: string, systemPrompt: string, token: string) {
  const job = autoTestJobs.get(jobId)!;
  const noop = (_e: string, _d: unknown) => {};

  try {
    const kbChunks = getAllChunks();
    const kbText = kbChunks.length > 0
      ? `\n\n--- БАЗА ЗНАНИЙ ---\n${kbChunks.join("\n\n---\n")}\n--- КОНЕЦ БАЗЫ ЗНАНИЙ ---`
      : "";

    // Run all 5 dialogs in parallel
    const results = await Promise.all(
      PERSONAS.map(async (persona) => {
        const messages = await runOneDialog(persona, systemPrompt, kbText, token, noop, 12);
        job.dialogs.push({ persona, messages });
        return { persona, messages };
      })
    );

    job.phase = "analyzing";

    const dialogsText = results
      .map(({ persona, messages }) => {
        const transcript = messages
          .map(m => `${m.role === "user" ? "ПОКУПАТЕЛЬ" : "AI-ПРОДАЖНИК"}: ${m.content}`)
          .join("\n\n");
        return `=== ДИАЛОГ ${persona.id}: ${persona.name} (${persona.type}) ===\n\n${transcript}`;
      })
      .join("\n\n\n");

    const analysisPrompt = `Ты — эксперт по анализу и улучшению промптов для AI-продажников.

СИСТЕМНЫЙ ПРОМПТ AI-ПРОДАЖНИКА:
\`\`\`
${systemPrompt}
\`\`\`

${dialogsText}

ЗАДАЧА:
1. Найди повторяющиеся паттерны ошибок и слабые места промпта по всем 5 диалогам
2. Сформулируй ровно 5 КОНКРЕТНЫХ рекомендаций — не "лучше выявлять потребности", а точные правила вроде "добавить правило: не переходить к тарифам, пока клиент не назвал свою профессию, боль и цель"
3. Перепиши промпт целиком с учётом всех рекомендаций

Ответ строго в JSON (без текста до и после):
{
  "recommendations": ["рекомендация 1", "рекомендация 2", "рекомендация 3", "рекомендация 4", "рекомендация 5"],
  "improvedPrompt": "полный текст улучшенного промпта"
}`;

    const analysisRes = await fetch(`${PROXYAPI_BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify({
        model: ANALYSIS_MODEL,
        max_completion_tokens: 12000,
        messages: [{ role: "user", content: analysisPrompt }],
      }),
    });

    const analysisBody = await analysisRes.text();
    if (!analysisRes.ok) throw new Error(`ProxyAPI analysis ${analysisRes.status}: ${analysisBody.slice(0, 300)}`);

    const analysisData = JSON.parse(analysisBody) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = analysisData.choices?.[0]?.message?.content?.trim() ?? "";
    const parsed = await parseModelJson(raw);

    job.recommendations = parsed.recommendations;
    job.improvedPrompt = parsed.improvedPrompt;
    job.status = "done";

  } catch (err) {
    job.status = "error";
    job.error = err instanceof Error ? err.message : String(err);
  }
}

// POST /api/tester/auto-test/start — enqueue job, return jobId immediately
router.post("/auto-test/start", (req, res) => {
  const { systemPrompt, token } = req.body as { systemPrompt?: string; token?: string };

  if (!token?.trim()) { res.status(401).json({ error: "API-токен не задан." }); return; }
  if (!systemPrompt?.trim()) { res.status(400).json({ error: "systemPrompt is required" }); return; }

  const jobId = crypto.randomUUID();
  const job: AutoTestJob = { status: "running", phase: "dialogs", dialogs: [] };
  autoTestJobs.set(jobId, job);

  // Fire-and-forget — runs in background, no await
  runAutoTestJob(jobId, systemPrompt, token).catch(() => {});

  // Clean up old jobs (keep last 20)
  if (autoTestJobs.size > 20) {
    const oldest = autoTestJobs.keys().next().value;
    if (oldest) autoTestJobs.delete(oldest);
  }

  res.json({ jobId });
});

// GET /api/tester/auto-test/status/:jobId — poll for result (no-cache)
router.get("/auto-test/status/:jobId", (req, res) => {
  // Prevent all caching so clients always get a fresh response
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");

  const job = autoTestJobs.get(req.params.jobId);
  if (!job) { res.status(404).json({ error: "Задание не найдено. Возможно, сервер был перезапущен." }); return; }

  if (job.status === "running") {
    res.json({
      status: "running",
      phase: job.phase,
      dialogsDone: job.dialogs.length,
    });
    return;
  }

  if (job.status === "error") {
    res.status(200).json({ status: "error", error: job.error });
    return;
  }

  // done
  res.json({
    status: "done",
    recommendations: job.recommendations,
    improvedPrompt: job.improvedPrompt,
    dialogs: job.dialogs.map(({ persona, messages }) => ({ persona, messages })),
  });
});

export default router;
