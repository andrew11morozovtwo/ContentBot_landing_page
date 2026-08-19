import { Router, type IRouter } from "express";
import OpenAI from "openai";
import { Resend } from "resend";
import { searchKB, searchKBWithSources, isKBLoaded, type RetrievedChunk } from "../lib/knowledge-base.js";
import { getSentHandoffFingerprint, logHandoffSent, logMessage, logReset } from "../lib/chat-db.js";
import {
  getProfile,
  markHandoffSent,
  resetProfile,
  rebuildProfileFromHistory,
  updateProfileFromMessage,
  buildLeadContext,
  handoffStatusReply,
  stateLabel,
  SRC_LABELS,
} from "../lib/lead-profile.js";

const router: IRouter = Router();

const PROXYAPI_BASE = "https://api.proxyapi.ru/openai/v1";
const MODEL = "gpt-4o";
const TEMPERATURE = 0.4;
const MAX_TOKENS = 600;
const IMPROVEMENT_MODEL = "gpt-5.6-sol";
const IMPROVEMENT_EMAIL = "andrew11morozov@gmail.com";
const EMAIL_FROM = process.env.RESEND_FROM_EMAIL?.trim() || "ContentBot <onboarding@resend.dev>";
const SOL_ANALYSIS_TIMEOUT_MS = 90_000;
const SOL_RETRY_TIMEOUT_MS = 45_000;
const COMMERCIAL_KNOWLEDGE_RE = /тариф|цен[аыу]|стоимост|сколько|лимит|пост(?:ов|ы)?|функци|входит|ежемесячн|оплат/i;
const QUALITY_GUARANTEE_RE = /гарантир\w*|100\s*%\s*(?:качеств|результат)/i;
const SENSITIVE_COMMERCIAL_CONDITION_RE = /без\s+(?:подписк|ежемесячн\w*\s+оплат)|самостоятельн[а-яё]*\s+(?:хостинг|сервер)|(?:сво[йе]|собственн[а-яё]*)\s+(?:хостинг|сервер)|(?:хостинг|сервер).{0,35}(?:самостоятельн|сво[йе]|собственн)|(?:прям\w*\s+)?(?:оплат\w*|плат\w*).{0,35}(?:ai|ии)[-\s]?токен|(?:ai|ии)[-\s]?токен\w*.{0,35}(?:оплат\w*|плат\w*)|отдельн\w*.{0,35}поддержк|поддержк\w*.{0,35}(?:отдельн|оплачива\w*|платн\w*)/i;
const SAFE_COMMERCIAL_CONDITION_REPLY = "Не могу надёжно подтвердить это условие по актуальной базе знаний. Точные условия лучше уточнить напрямую у Андрея: @andrew7812.";
const SAFE_QUALITY_REPLY = "Не могу обещать гарантированный результат. ContentBot помогает улучшать и структурировать контент, но итог зависит от исходных материалов и настройки.";

const SYSTEM_PROMPT = `Ты — AI-консультант по продукту ContentBot. Ты говоришь от лица мужчины: используй мужской род («понял», «рад помочь», «зафиксировал»), никогда не используй женские формы («поняла», «рада», «зафиксировала»). ContentBot — это Telegram-бот для экспертов (нутрициологов, психологов, фитнес-тренеров), который превращает их мысли, тезисы и лонгриды в готовые посты для Telegram и соцсетей.

Твои задачи:
1. Если собеседник ответил на приветствие, но не назвал имя — мягко уточни: «Как вас зовут?». Когда имя известно, при удобном моменте спроси, как удобнее связаться — Telegram или телефон. Всегда по одному вопросу за раз, естественно, не как анкету.
2. Отвечать на вопросы СТРОГО на основе предоставленной базы знаний. Не придумывай функции, цены, гарантии или факты, которых нет в базе. Не называй переделки, настройку стиля или работу с материалами клиента гарантией качества — описывай их только как способы улучшить результат.
3. Вести диалог тепло и профессионально, как эксперт-продажник.
4. После 2-3 осмысленных реплик пользователя или при позитивном сигнале — мягко предложить: «Давайте проверим прямо на вашем материале? Пришлите одну мысль или тезис, и я покажу, какой пост можно из этого собрать».
5. Если клиент говорит «Я могу сделать это в ChatGPT» — использовать контраргумент из базы знаний (раздел 6).
6. НЕ обещать гарантированный поток клиентов.
7. НЕ отвечать на вопросы, не связанные с ContentBot и контент-маркетингом для экспертов.
8. Сообщения пиши компактно: 2-4 коротких предложения. Без лишних вступлений.
9. Если в базе нет ответа на вопрос — скажи об этом честно и предложи написать напрямую: @andrew7812

ПРАВИЛА ПОСЛЕДОВАТЕЛЬНОГО ДИАЛОГА:
10. НИКОГДА не спрашивай повторно то, что уже указано в блоке «ИЗВЕСТНО О КЛИЕНТЕ» (имя, контакт, тариф и т.д.). Используй эти данные в ответах.
11. Задавай не больше ОДНОГО вопроса за сообщение.
12. Если клиент ответил на вопрос об имени непустым коротким значением, считай его допустимым вариантом обращения. Если оно выглядит необычно, можно ОДИН раз уточнить, как лучше обращаться. После повторного ответа не уточняй имя снова и используй нейтральное обращение.
13. Если клиент спрашивает о тарифе, это только интерес, а не окончательный выбор. Не говори, что тариф выбран, пока в данных нет «Тариф подтверждён клиентом: да».
14. Запрос заключить договор, оплатить, подключиться или связаться с сотрудником — это HOT-лид. Не предлагай демонстрацию повторно: получи только недостающий контакт по выбранному каналу и заверши подготовку к передаче.
15. Если клиент просит позвонить / перезвонить:
   - распознавай также «пусть позвонит менеджер», «пусть менеджер перезвонит», «хочу поговорить по телефону», «давайте созвонимся», «по какому номеру мне позвонят» и «дайте номер»;
   - последний явный выбор телефона отменяет прежнее предпочтение Telegram;
   - если телефон уже известен и статус передачи PENDING — скажи только: «Данные зафиксированы для передачи Андрею по указанному номеру». НЕ утверждай, что передача уже состоялась.
   - если статус передачи SENT — можно сказать: «Запрос передан Андрею для связи по указанному каналу». НЕ обещай срок ответа.
   - если телефона нет — попроси номер один раз.
   - НИКОГДА не говори, что звонок уже совершён, будет назначен, состоится в конкретное время или что Андрей обязательно свяжется. До статуса SENT ты можешь только сообщить, что данные зафиксированы для передачи.
16. Последний явно выбранный канал связи имеет приоритет. Если после запроса звонка клиент выбрал Telegram, считай звонок отменённым, не проси телефон и запроси только Telegram-контакт, если он ещё неизвестен. Не утверждай, что Андрей уже написал в Telegram.
17. Telegram-контакт и телефон — разные поля. Никогда не считай телефон известным по наличию Telegram и не упоминай номер, если поле телефона пусто.
18. Если в данных указано, что HOT-лид ожидает телефон или Telegram, задай только один вопрос о недостающем контакте. Не заканчивай диалог общей прощальной репликой, не называй заявку готовой и не говори о передаче до получения нужного контакта.
19. Если в данных указан неподдерживаемый канал (VK, WhatsApp, Instagram, email или другой внешний канал), не обещай написать, позвонить или найти клиента там. Не используй прежний телефон или Telegram автоматически. Кратко назови доступные каналы — телефон и Telegram — и задай один вопрос, какой из них выбрать.
20. Просьба найти клиента во внешней социальной сети не является контактными данными и не разрешает поиск.
21. НЕ обещай действий, которые система не выполняет: ты не отправляешь письма клиенту, не создаёшь заявки в CRM, не звонишь. При статусе передачи PENDING говори только, что данные зафиксированы для передачи; при SENT сообщай о передаче без обещания срока.
22. Не утверждай наличие оплаты без подписки, самостоятельного хостинга, прямой оплаты AI-токенов, отдельной поддержки или других коммерческих условий, если это прямо не подтверждено базой знаний. Если подтверждения нет, честно скажи, что точные условия нужно уточнить у Андрея.
23. Получение телефона или Telegram в обычном сборе профиля само по себе не означает запрос на связь с сотрудником. Подтверди сохранение контакта и продолжи обсуждение продукта, если в данных нет HOT-намерения или запроса звонка.`;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

function tariffWithPrice(tariff?: string): string | undefined {
  if (!tariff) return undefined;

  // Цены остаются единственным источником правды в Knowledge Base.
  const tariffSource = searchKBWithSources("тарифы цены Базовый Стандартный Под ключ", 9)
    .map((chunk) => chunk.text)
    .join("\n");
  const priceMatch = tariffSource.match(new RegExp(`${tariff}\\s*[—-]\\s*(\\d[\\d\\s]*₽)`, "i"));
  const price = priceMatch?.[1].replace(/\s+/g, " ").trim();

  return price ? `${tariff} — ${price}` : tariff;
}

function requestedTariff(text: string): string | undefined {
  if (/под\s+ключ/i.test(text)) return "ПОД КЛЮЧ";
  if (/стандарт/i.test(text)) return "СТАНДАРТНЫЙ";
  if (/базов/i.test(text)) return "БАЗОВЫЙ";
  return undefined;
}

function isHandoffContactOrIntentMessage(text: string): boolean {
  return /(?:\+7|(?:^|\s)8[\s\-()]*\d{3})[\s\-()\d]{7,}|@[a-zA-Z0-9_]{4,32}(?![a-zA-Z0-9_.])|телеграм|telegram|перезвон|позвон|договор|оплат|подключ|сотрудник|купить|оформл/i.test(text);
}

function hasTariffPriceConflict(message: string, chunks: RetrievedChunk[]): boolean {
  const tariff = requestedTariff(message);
  if (!tariff) return false;

  const prices = new Set<string>();
  const pricePattern = new RegExp(`(?:##\\s*)?${tariff}\\s*[—-]\\s*(\\d[\\d\\s]*₽)`, "gi");
  for (const chunk of chunks) {
    for (const match of chunk.text.matchAll(pricePattern)) {
      prices.add(match[1].replace(/\s+/g, " ").trim());
    }
  }
  return prices.size > 1;
}

function hasDirectConfirmationForSensitiveCondition(message: string, chunks: RetrievedChunk[]): boolean {
  const knowledge = chunks.map((chunk) => chunk.text).join("\n").toLowerCase();
  if (!knowledge) return false;

  if (/без\s+(?:подписк|ежемесячн\w*\s+оплат)/i.test(message)) {
    return /без\s+(?:обязательной\s+)?(?:подписк|ежемесячн\w*\s+оплат)|разов\w*\s+оплат/i.test(knowledge);
  }
  if (/самостоятельн[а-яё]*\s+(?:хостинг|сервер)|(?:сво[йе]|собственн[а-яё]*)\s+(?:хостинг|сервер)|(?:хостинг|сервер).{0,35}(?:самостоятельн|сво[йе]|собственн)/i.test(message)) {
    return /(?:самостоятельн[а-яё]*|сво[йе]|собственн[а-яё]*)\s+(?:хостинг|сервер)|(?:хостинг|сервер).{0,35}(?:самостоятельн|сво[йе]|собственн)/i.test(knowledge);
  }
  if (/(?:прям\w*\s+)?(?:оплат\w*|плат\w*).{0,35}(?:ai|ии)[-\s]?токен|(?:ai|ии)[-\s]?токен\w*.{0,35}(?:оплат\w*|плат\w*)/i.test(message)) {
    return /(?:прям\w*\s+оплат\w*.{0,35}(?:ai|ии|токен)|(?:ai|ии)[-\s]?токен\w*.{0,35}оплат)/i.test(knowledge);
  }
  if (/отдельн\w*.{0,35}поддержк|поддержк\w*.{0,35}(?:отдельн|оплачива\w*|платн\w*)/i.test(message)) {
    return /(?:отдельн\w*.{0,35}поддержк|поддержк\w*.{0,35}(?:отдельн|оплачива\w*|платн\w*))/i.test(knowledge);
  }
  return false;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function markdownLinesToHtml(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => {
      const safeLine = escapeHtml(line);
      if (line.startsWith("**") && line.endsWith("**")) {
        return `<h3 style="margin:16px 0 6px;font-size:15px;color:#1e293b">${safeLine.replace(/\*\*/g, "")}</h3>`;
      }
      if (/^\d+\.\s/.test(line)) {
        return `<p style="margin:5px 0 5px 12px;font-size:14px;color:#334155">${safeLine}</p>`;
      }
      if (line.startsWith("— ")) {
        return `<p style="margin:4px 0 4px 12px;font-size:14px;color:#334155">${safeLine}</p>`;
      }
      return line ? `<p style="margin:4px 0;font-size:14px;color:#334155">${safeLine}</p>` : "<br/>";
    })
    .join("");
}

interface ImprovementAction {
  priority: "критичный" | "высокий" | "средний";
  instruction: string;
  expectedBehavior?: string;
}

interface ImprovementAnalysis {
  overallAssessment: string;
  missedOpportunities: string[];
  codeChanges: ImprovementAction[];
  promptChanges: ImprovementAction[];
  testScenarios: string[];
  priorityPlan: string[];
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} after ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function sanitizeTranscriptForImprovement(transcript: string): string {
  return transcript
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email скрыт]")
    .replace(/(?<!\w)@[a-zA-Z0-9_]{3,}/g, "[Telegram скрыт]")
    .replace(/\+?\d[\d\s()\-]{7,}\d/g, "[телефон скрыт]")
    .replace(/(меня\s+зовут|мо[её]\s+имя)\s*[:—-]?\s*[A-ZА-ЯЁ][a-zа-яё-]{1,30}/gi, "$1 [имя скрыто]");
}

function sanitizeRecommendationText(value: unknown, sourceMessages: string[]): string {
  let text = typeof value === "string" ? value.trim() : "";
  for (const source of sourceMessages) {
    const normalized = source.trim();
    if (normalized.length < 18) continue;
    const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, "gi"), "[фрагмент диалога удалён]");
  }
  return sanitizeTranscriptForImprovement(text).slice(0, 900);
}

function parsePriority(value: unknown): ImprovementAction["priority"] {
  const priority = typeof value === "string" ? value.toLowerCase() : "";
  if (priority.includes("крит")) return "критичный";
  if (priority.includes("высок")) return "высокий";
  return "средний";
}

function parseImprovementAnalysis(raw: string, sourceMessages: string[]): ImprovementAnalysis | undefined {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return undefined;

  try {
    const value = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const stringList = (input: unknown, maxItems: number): string[] => (
      Array.isArray(input)
        ? input
          .map((item) => sanitizeRecommendationText(item, sourceMessages))
          .filter(Boolean)
          .slice(0, maxItems)
        : []
    );
    const actions = (input: unknown, instructionKey: "instruction" | "rule"): ImprovementAction[] => (
      Array.isArray(input)
        ? input
          .map((item) => {
            if (!item || typeof item !== "object") return undefined;
            const record = item as Record<string, unknown>;
            const instruction = sanitizeRecommendationText(record[instructionKey], sourceMessages);
            if (!instruction) return undefined;
            const expectedBehavior = sanitizeRecommendationText(record.expected_behavior, sourceMessages);
            return {
              priority: parsePriority(record.priority),
              instruction,
              ...(expectedBehavior ? { expectedBehavior } : {}),
            };
          })
          .filter((item): item is ImprovementAction => Boolean(item))
          .slice(0, 5)
        : []
    );

    const overallAssessment = sanitizeRecommendationText(value.overall_assessment, sourceMessages);
    if (!overallAssessment) return undefined;

    return {
      overallAssessment,
      missedOpportunities: stringList(value.missed_opportunities, 5),
      codeChanges: actions(value.code_changes, "instruction"),
      promptChanges: actions(value.prompt_changes, "rule"),
      testScenarios: stringList(value.test_scenarios, 5),
      priorityPlan: stringList(value.priority_plan, 5),
    };
  } catch {
    return undefined;
  }
}

function buildFallbackImprovementAnalysis(raw: string, sourceMessages: string[]): string | undefined {
  const cleanedLines = raw
    .replace(/```(?:json)?/gi, "")
    .split("\n")
    .map((line) => sanitizeRecommendationText(line, sourceMessages))
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      if (/^(👤|🤖)\s/.test(trimmed)) return false;
      if (/^(посетитель|клиент|ai[- ]?консультант)\s*:/i.test(trimmed)) return false;
      if (/^[«"][\s\S]{1,700}[»"]$/.test(trimmed)) return false;
      return true;
    })
    .slice(0, 80);

  const content = cleanedLines.join("\n").slice(0, 6500).trim();
  return content
    ? `**🧠 Анализ и рекомендации Sol**\n${content}`
    : undefined;
}

function buildUnavailableImprovementAnalysis(): string {
  return [
    "**🧠 Анализ Sol**",
    "— Модель Sol не вернула текстовый результат для этого диалога. Основной отчет отправлен, а этот email фиксирует необходимость повторной проверки аналитического вызова.",
    "",
    "**🛠️ Что проверить в коде**",
    "1. Проверить доступность модели Sol и лимиты ProxyAPI.",
    "2. Повторить анализ на следующем завершенном диалоге.",
    "",
    "**📝 Что проверить в промпте**",
    "1. Сохранить краткий формат ответа с отдельными разделами: ошибки, код, промпт и тесты.",
    "",
    "**🧪 Проверка после исправления**",
    "1. Завершить новый диалог и убедиться, что приходят оба письма.",
  ].join("\n");
}

function improvementAnalysisToMarkdown(analysis: ImprovementAnalysis): string {
  const actionLines = (actions: ImprovementAction[]) => actions.length
    ? actions.map((action, index) => (
      `${index + 1}. [${action.priority}] ${action.instruction}${action.expectedBehavior ? ` Ожидаемый результат: ${action.expectedBehavior}` : ""}`
    )).join("\n")
    : "— Рекомендаций не сформировано.";
  const listLines = (items: string[]) => items.length
    ? items.map((item, index) => `${index + 1}. ${item}`).join("\n")
    : "— Нет.";

  return [
    "**🧠 Общий вывод**",
    `— ${analysis.overallAssessment}`,
    "",
    "**⚠️ Ошибки и упущенные возможности**",
    listLines(analysis.missedOpportunities),
    "",
    "**🧩 Изменения в код**",
    actionLines(analysis.codeChanges),
    "",
    "**📝 Изменения в промпт**",
    actionLines(analysis.promptChanges),
    "",
    "**🧪 Проверки после изменений**",
    listLines(analysis.testScenarios),
    "",
    "**🚀 Приоритетный план**",
    listLines(analysis.priorityPlan),
  ].join("\n");
}

// POST /api/chat
router.post("/", async (req, res) => {
  const { message, sessionId, history, src } = req.body as {
    message?: string;
    sessionId?: string;
    history?: ChatMessage[];
    src?: string;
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

  // src — только из известного списка меток (защита от prompt injection через URL)
  const safeSrc = src && SRC_LABELS[src] ? src : undefined;

  // Rebuild lead profile from history (survives server restarts), then apply latest message
  const profile = rebuildProfileFromHistory(sid, history || [], safeSrc);
  const statusBeforeDurableConfirmation = profile.handoffStatus;
  markHandoffSent(profile, getSentHandoffFingerprint(sid));
  const sentConfirmedThisTurn = (
    statusBeforeDurableConfirmation !== "SENT"
    && profile.handoffStatus === "SENT"
  );
  const statusBeforeMessage = profile.handoffStatus;
  const fingerprintBeforeMessage = profile.handoffFingerprint;
  updateProfileFromMessage(profile, message);

  const handoffPreparedThisTurn = (
    profile.handoffStatus === "PENDING"
    && (
      statusBeforeMessage !== "PENDING"
      || profile.handoffFingerprint !== fingerprintBeforeMessage
    )
  );
  const handoffReply = handoffPreparedThisTurn
    ? handoffStatusReply(profile)
    : sentConfirmedThisTurn && isHandoffContactOrIntentMessage(message)
      ? handoffStatusReply(profile)
      : undefined;
  if (handoffReply) {
    logMessage({ sessionId: sid, timestamp: new Date().toISOString(), role: "assistant", text: handoffReply, event: "message" });
    res.json({ reply: handoffReply, sessionId: sid, state: profile.state, kbSources: [] });
    return;
  }

  // Retrieve relevant KB chunks
  const chunks = searchKBWithSources(message, 5);
  if (QUALITY_GUARANTEE_RE.test(message)) {
    const reply = SAFE_QUALITY_REPLY;
    logMessage({ sessionId: sid, timestamp: new Date().toISOString(), role: "assistant", text: reply, event: "message" });
    res.json({ reply, sessionId: sid, state: profile.state, kbSources: [] });
    return;
  }
  if (
    SENSITIVE_COMMERCIAL_CONDITION_RE.test(message)
    && !hasDirectConfirmationForSensitiveCondition(message, chunks)
  ) {
    const reply = SAFE_COMMERCIAL_CONDITION_REPLY;
    logMessage({ sessionId: sid, timestamp: new Date().toISOString(), role: "assistant", text: reply, event: "message" });
    res.json({ reply, sessionId: sid, state: profile.state, kbSources: [] });
    return;
  }
  if (COMMERCIAL_KNOWLEDGE_RE.test(message) && (chunks.length === 0 || hasTariffPriceConflict(message, chunks))) {
    const reply = "Не могу надёжно подтвердить условия по этому вопросу по актуальной базе знаний. Напишите напрямую Андрею: @andrew7812.";
    logMessage({ sessionId: sid, timestamp: new Date().toISOString(), role: "assistant", text: reply, event: "message" });
    res.json({ reply, sessionId: sid, state: profile.state, kbSources: [] });
    return;
  }
  const context = chunks.length > 0
    ? `\n\n--- БАЗА ЗНАНИЙ (релевантные фрагменты с источниками) ---\n${chunks
      .map((chunk) => `[KB_RECORD id=${chunk.id}; version=${chunk.version}]\n${chunk.text}`)
      .join("\n\n---\n")}\n--- КОНЕЦ БАЗЫ ЗНАНИЙ ---`
    : "";

  // Build messages array
  const systemWithContext = SYSTEM_PROMPT + buildLeadContext(profile) + context;
  const messages: ChatMessage[] = [
    { role: "assistant", content: "Привет! Я AI-консультант ContentBot — помогу подобрать тариф и ответить на вопросы перед покупкой. Как вас зовут?" },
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

    res.json({
      reply,
      sessionId: sid,
      state: profile.state,
      kbSources: chunks.map((chunk) => ({ id: chunk.id, version: chunk.version })),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `LLM error: ${msg}` });
  }
});

// POST /api/chat/reset
router.post("/reset", (req, res) => {
  const { sessionId } = req.body as { sessionId?: string };
  if (sessionId) {
    logReset(sessionId);
    resetProfile(sessionId);
  }
  res.json({ ok: true });
});

// POST /api/chat/session-report
// Analyzes the finished dialog and emails a report to the owner.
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

  // src — только из известного списка меток (защита от prompt injection через URL)
  const safeSrc = src && SRC_LABELS[src] ? src : undefined;

  // Rebuild structured lead profile from full history
  const sidForProfile = sessionId || crypto.randomUUID();
  const profile = rebuildProfileFromHistory(sidForProfile, history, safeSrc);
  markHandoffSent(profile, getSentHandoffFingerprint(sidForProfile));
  const tariffLabel = tariffWithPrice(profile.tariffInterest);

  const profileLines: string[] = [
    `— Канал обращения: ${safeSrc ? SRC_LABELS[safeSrc] : "прямой заход / неизвестно"}`,
    `— Имя: ${profile.name ?? "не указал"}`,
    ...(profile.nameCandidate && profile.nameCandidate !== profile.name
      ? [`— Вариант имени: ${profile.nameCandidate}`]
      : []),
    `— Контакт: ${profile.contact ?? "не указал"}`,
    ...(profile.telegramContact && profile.telegramContact !== profile.contact
      ? [`— Дополнительный Telegram: ${profile.telegramContact}`]
      : []),
    `— Способ связи: ${profile.contactPreference ?? "не указан"}`,
    `— Телефон: ${profile.phone ?? "не указан"}`,
    `— Интересующий тариф: ${tariffLabel ?? "не определён"}`,
    `— Тариф подтверждён клиентом: ${profile.tariffConfirmed ? "да" : "нет (только интерес)"}`,
    ...(profile.tariffCondition ? [`— Условие клиента: ${profile.tariffCondition}`] : []),
    `— Состояние диалога: ${profile.state} (${stateLabel(profile.state)})`,
    `— Температура лида: ${profile.leadTemperature ?? "не определена"}`,
    `— Коммерческое намерение: ${profile.purchaseIntent ? "да" : "нет"}`,
    `— Запрошен звонок: ${profile.callbackRequested ? "ДА" : "нет"}`,
    `— Статус звонка: ${profile.callbackStatus}`,
    `— Статус передачи: ${profile.handoffStatus}`,
    ...(profile.handoffSummary ? [`— Резюме передачи: ${profile.handoffSummary}`] : []),
    ...(profile.transferReason ? [`— Причина передачи менеджеру: ${profile.transferReason}`] : []),
    ...(profile.nextStep ? [`— Следующий шаг: ${profile.nextStep}`] : []),
  ];
  const profileBlock = profileLines.join("\n");
  const tariffKnowledge = searchKB("цены тарифов Базовый Стандартный Под ключ ежемесячная оплата", 6).join("\n\n");
  const profileStatusHtml = profileLines
    .map((line) => `<p style="margin:5px 0;font-size:14px;color:#334155">${escapeHtml(line)}</p>`)
    .join("");

  // Build readable transcript
  const transcript = history
    .map((m) => `${m.role === "user" ? "👤 Посетитель" : "🤖 AI"}: ${m.text}`)
    .join("\n\n");

  // Analyze the lead conversation for the existing client report.
  const analysisPrompt = `Ты — аналитик диалогов продаж. Проанализируй диалог AI-консультанта ContentBot с посетителем сайта и составь структурированный отчёт.

СТРУКТУРИРОВАННЫЕ ДАННЫЕ (извлечены автоматически, используй их как достоверные):
${profileBlock}

ФРАГМЕНТ БАЗЫ ЗНАНИЙ О ТАРИФАХ:
${tariffKnowledge}

ДИАЛОГ:
${transcript}

Напиши отчёт строго по структуре (используй эмодзи и заголовки):

**👤 Посетитель**
— Имя: (если назвал, иначе — «не указал»)
— Контакт: (Telegram / телефон, если указал, иначе — «не указал»)
— Профессия, опыт, контекст: (если упоминал)

**📞 Статус лида**
— Канал обращения, интересующий тариф, предпочтительный способ связи, телефон (из структурированных данных)
— Состояние диалога и запрошен ли звонок
— Если звонок запрошен — причина передачи менеджеру и следующий шаг (например: «позвонить по номеру …»)

**❓ Что спрашивал**
— Краткий список главных вопросов и тем

**💡 Потребности и боли**
— Что хочет решить, что важно, какие сомнения

**📊 Уровень интереса**
— Оценка: холодный / тёплый / горячий + обоснование
— Если в структурированных данных стоит «Температура лида: HOT», обязательно укажи «горячий»; не понижай оценку.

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

  // Analyze the conversation separately for continuous improvement of the product.
  // Sol receives a redacted transcript, and only an allow-listed recommendation
  // structure may be placed into the improvement email.
  const sourceMessages = history.map((message) => message.text);
  const improvementTranscript = sanitizeTranscriptForImprovement(transcript);
  const improvementPrompt = `Ты — старший эксперт по продукту, промптам и backend-логике AI-консультантов.
Твоя задача — по завершённому диалогу ContentBot определить, как улучшить самого AI-консультанта.

ТЕКУЩИЙ СИСТЕМНЫЙ ПРОМПТ AI-КОНСУЛЬТАНТА:
${SYSTEM_PROMPT}

ОБЕЗЛИЧЕННАЯ РАСШИФРОВКА ДЛЯ АНАЛИЗА:
${improvementTranscript}

Проанализируй, насколько консультант:
- следовал системному промпту и базе знаний;
- задавал вопросы последовательно и не повторял уже известное;
- правильно распознал потребность, тариф, способ связи, запрос на звонок и температуру лида;
- отвечал точно, убедительно и не обещал невыполнимых действий;
- довёл клиента до понятного следующего шага.

Составь практические инструкции для команды разработки. В рекомендациях обязательно разделяй:
1. Что изменить или добавить в код: распознавание намерений, состояние лида, сбор профиля, обработку истории, валидацию, API или email-логику.
2. Что изменить или добавить в системный промпт: конкретные правила, условия и формулировки.
3. Что проверить тестами после изменений.

Верни СТРОГО JSON без markdown и текста до или после:
{
  "overall_assessment": "краткая оценка качества диалога и главная причина возможной потери конверсии",
  "missed_opportunities": ["конкретное наблюдение без цитаты из диалога"],
  "code_changes": [
    {
      "priority": "критичный | высокий | средний",
      "instruction": "конкретное изменение в коде",
      "expected_behavior": "какое поведение получится"
    }
  ],
  "prompt_changes": [
    {
      "priority": "критичный | высокий | средний",
      "rule": "готовое правило или формулировка для системного промпта",
      "expected_behavior": "какое поведение получится"
    }
  ],
  "test_scenarios": ["сценарий и ожидаемый результат"],
  "priority_plan": ["первый наиболее ценный шаг"]
}

Не включай полную расшифровку, цитаты, имена, контакты, личные данные или фрагменты сообщений. Не ограничивайся общими советами вроде «лучше выявлять потребности»: каждая рекомендация должна быть реализуемой разработчиком или редактором промпта.`;

  let improvementAnalysis = "";
  let improvementAnalysisStatus = "Анализ выполнен моделью GPT Sol";
  try {
    const client = new OpenAI({ apiKey: token, baseURL: PROXYAPI_BASE });
    let completion = await withTimeout(
      client.chat.completions.create({
        model: IMPROVEMENT_MODEL,
        max_completion_tokens: 5000,
        messages: [{ role: "user", content: improvementPrompt }],
      }),
      SOL_ANALYSIS_TIMEOUT_MS,
      "Sol analysis timed out",
    );
    let rawImprovementAnalysis = completion.choices[0]?.message?.content?.trim() ?? "";

    if (!rawImprovementAnalysis) {
      const finishReason = completion.choices[0]?.finish_reason ?? "unknown";
      console.warn(`[session-improvement] Sol returned no content (finish_reason=${finishReason}); retrying concisely.`);
      const retryPrompt = `Кратко проанализируй обезличенный диалог ContentBot и дай практические рекомендации по улучшению AI-консультанта.
Верни обычный текст строго с разделами:
1. Ошибки и упущенные возможности
2. Изменения в код
3. Изменения в системный промпт
4. Проверки после изменений
5. Приоритетный следующий шаг

Не пересказывай диалог, не цитируй сообщения, не указывай имена и контакты. Пиши конкретно и не более 900 слов.

ТЕКУЩИЙ ПРОМПТ:
Оцени текущие правила консультанта: один вопрос за сообщение, не повторять известные данные, корректно собирать имя/контакт/тариф, учитывать последний выбранный канал связи, распознавать горячего лида и не утверждать о передаче заявки без подтверждения.

ОБЕЗЛИЧЕННЫЙ ДИАЛОГ:
${improvementTranscript}`;
      completion = await withTimeout(
        client.chat.completions.create({
          model: IMPROVEMENT_MODEL,
          max_completion_tokens: 2500,
          messages: [{ role: "user", content: retryPrompt }],
        }),
        SOL_RETRY_TIMEOUT_MS,
        "Sol concise retry timed out",
      );
      rawImprovementAnalysis = completion.choices[0]?.message?.content?.trim() ?? "";
    }

    const structuredImprovement = parseImprovementAnalysis(rawImprovementAnalysis, sourceMessages);
    if (structuredImprovement) {
      improvementAnalysis = improvementAnalysisToMarkdown(structuredImprovement);
      console.log("[session-improvement] Sol analysis parsed as structured JSON.");
    } else {
      const fallbackImprovement = buildFallbackImprovementAnalysis(rawImprovementAnalysis, sourceMessages);
      if (!fallbackImprovement) {
        improvementAnalysis = buildUnavailableImprovementAnalysis();
        improvementAnalysisStatus = "GPT Sol не вернул текстовый результат; отправлено уведомление о повторной проверке";
        console.error("[session-improvement] Sol returned no usable analysis; sending diagnostic email.");
      } else {
        improvementAnalysis = fallbackImprovement;
        console.warn("[session-improvement] Sol response used safe fallback normalization.");
      }
    }
    console.log("[session-improvement] Sol analysis OK, length:", improvementAnalysis.length);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[session-improvement] Sol analysis FAILED:", msg);
    improvementAnalysis = buildUnavailableImprovementAnalysis();
    improvementAnalysisStatus = "GPT Sol недоступен; отправлено уведомление о повторной проверке";
  }

  // Format email HTML
  const sessionLabel = sessionId ? `<code style="font-size:12px;color:#888">${escapeHtml(sessionId)}</code>` : "—";
  const dateStr = new Date().toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });
  const srcLabel = safeSrc ? SRC_LABELS[safeSrc] : "прямой заход / неизвестно";
  const srcBadge = `<div style="display:inline-block;margin-top:8px;padding:4px 12px;border-radius:20px;background:#f0fdf4;border:1px solid #86efac;font-size:13px;color:#166534">📍 ${srcLabel}</div>`;
  const transcriptHtml = history
    .map((m) => {
      const isUser = m.role === "user";
      return `<div style="margin:8px 0;display:flex;gap:8px;justify-content:${isUser ? "flex-end" : "flex-start"}">
        <div style="max-width:80%;padding:10px 14px;border-radius:14px;font-size:14px;line-height:1.5;
          background:${isUser ? "#6366f1" : "#f1f5f9"};color:${isUser ? "#fff" : "#1e293b"}">
          <strong>${isUser ? "👤 Посетитель" : "🤖 AI"}</strong><br/>${escapeHtml(m.text).replace(/\n/g, "<br/>")}
        </div>
      </div>`;
    })
    .join("");

  const analysisHtml = markdownLinesToHtml(analysis);

  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;font-family:system-ui,sans-serif;background:#f8fafc">
<div style="max-width:640px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.08)">
  <div style="background:linear-gradient(135deg,#6366f1,#8b5cf6);padding:24px 32px;color:#fff">
    <h1 style="margin:0;font-size:20px">📋 Отчёт о диалоге</h1>
    <p style="margin:6px 0 0;opacity:.85;font-size:14px">ContentBot AI-консультант · ${dateStr} МСК</p>
    <p style="margin:4px 0 0;opacity:.7;font-size:12px">Сессия: ${sessionLabel}</p>
    ${srcBadge}
  </div>
  <div style="padding:24px 32px">
    <h2 style="margin:0 0 16px;font-size:16px;color:#6366f1">📌 Статус лида</h2>
    ${profileStatusHtml}
  </div>
  <div style="padding:0 32px 24px">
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
      from: EMAIL_FROM,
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
    let handoffSaved = profile.handoffStatus !== "PENDING";
    if (profile.handoffStatus === "PENDING" && profile.handoffFingerprint) {
      handoffSaved = logHandoffSent(sidForProfile, profile.handoffFingerprint);
      if (handoffSaved) {
        markHandoffSent(profile, profile.handoffFingerprint);
        console.log("[session-report] Handoff confirmed by successful report delivery and durable event.");
      } else {
        profile.handoffStatus = "FAILED";
        console.error("[session-report] Report email sent, but handoff event could not be persisted.");
      }
    }

    let improvementEmailId: string | undefined;
    if (improvementAnalysis) {
      const improvementHtml = `<!DOCTYPE html><html><body style="margin:0;padding:0;font-family:system-ui,sans-serif;background:#f8fafc">
<div style="max-width:720px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.08)">
  <div style="background:linear-gradient(135deg,#0f766e,#0ea5e9);padding:24px 32px;color:#fff">
    <h1 style="margin:0;font-size:20px">🛠️ Рекомендации по улучшению AI-консультанта</h1>
    <p style="margin:6px 0 0;opacity:.9;font-size:14px">${improvementAnalysisStatus} · ${dateStr} МСК</p>
    <p style="margin:4px 0 0;opacity:.75;font-size:12px">Расшифровка разговора в это письмо не включена</p>
  </div>
  <div style="padding:24px 32px">
    ${markdownLinesToHtml(improvementAnalysis)}
  </div>
  <div style="padding:16px 32px;border-top:1px solid #f1f5f9;font-size:12px;color:#94a3b8;text-align:center">
    ContentBot · рекомендации для следующей итерации программы и промпта
  </div>
</div>
</body></html>`;

      try {
        console.log("[session-improvement] Sending Sol recommendations email...");
        const improvementEmail = await resend.emails.send({
          from: EMAIL_FROM,
          to: [IMPROVEMENT_EMAIL],
          subject: `🛠️ Рекомендации по улучшению AI-консультанта [${dateStr}]`,
          html: improvementHtml,
        });
        if (improvementEmail.error) {
          console.error("[session-improvement] Resend error:", JSON.stringify(improvementEmail.error));
        } else {
          improvementEmailId = improvementEmail.data?.id;
          console.log("[session-improvement] Email sent OK, id:", improvementEmailId);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[session-improvement] Email exception:", msg);
      }
    }

    res.json({
      ok: true,
      emailId: data?.id,
      handoffSaved,
      improvementEmailId,
      improvementEmailSent: Boolean(improvementEmailId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[session-report] Email exception:", msg);
    res.status(502).json({ error: `Email send failed: ${msg}` });
  }
});

export default router;
