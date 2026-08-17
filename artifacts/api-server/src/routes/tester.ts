import { Router, type IRouter } from "express";
import OpenAI from "openai";
import { searchKB } from "../lib/knowledge-base.js";

const router: IRouter = Router();

const PROXYAPI_BASE = "https://api.proxyapi.ru/openai/v1";
const DIALOG_MODEL = "gpt-5.6-luna";
const ANALYSIS_MODEL = "gpt-5.6-sol";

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

  // RAG: retrieve relevant KB chunks
  const chunks = searchKB(message, 5);
  const context = chunks.length > 0
    ? `\n\n--- БАЗА ЗНАНИЙ (релевантные фрагменты) ---\n${chunks.join("\n\n---\n")}\n--- КОНЕЦ БАЗЫ ЗНАНИЙ ---`
    : "";

  const systemWithContext = systemPrompt + context;

  try {
    const client = new OpenAI({ apiKey: token, baseURL: PROXYAPI_BASE });
    const completion = await client.chat.completions.create({
      model: DIALOG_MODEL,
      temperature: 0.5,
      max_tokens: 500,
      messages: [
        { role: "system", content: systemWithContext },
        ...(history || []).slice(-14) as Array<{ role: "user" | "assistant"; content: string }>,
        { role: "user", content: message },
      ],
    });

    const reply = completion.choices[0]?.message?.content?.trim() ?? "Ошибка генерации ответа.";
    res.json({ reply });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `Ошибка LLM: ${msg}` });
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
      temperature: 0.2,
      max_tokens: 2000,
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
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `Ошибка LLM: ${msg}` });
  }
});

export default router;
