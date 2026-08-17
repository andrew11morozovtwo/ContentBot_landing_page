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

export default router;
