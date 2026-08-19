// ─── Lead profile: структурированная память о посетителе в рамках сессии ──────
// Извлекается детерминированно из истории диалога (без дополнительных LLM-вызовов),
// хранится в памяти процесса по sessionId и передаётся AI в системном контексте.

export type ConversationState =
  | "JUST_LOOKING"
  | "DISCOVERY"
  | "DEMO"
  | "PRICING"
  | "PURCHASE_INTENT"
  | "CALLBACK_REQUESTED"
  | "AWAITING_SUPPORTED_CHANNEL_CONFIRMATION"
  | "HANDOFF";

export type CallbackStatus = "NONE" | "REQUESTED" | "CANCELLED" | "CONTACT_READY";
export type HandoffStatus = "NOT_REQUIRED" | "PENDING" | "SENT" | "FAILED";
export type AwaitingContactType = "phone" | "telegram";

export interface LeadProfile {
  name?: string;
  nameCandidate?: string;
  preferredName?: string;
  nameClarificationAsked?: boolean;
  channel?: string;             // источник обращения (vk_personal, tg_channel, ...)
  contact?: string;             // @username или телефон
  telegramContact?: string;     // Telegram сохраняется отдельно, если приоритет у телефона
  contactPreference?: string;   // "Telegram" | "телефон"
  contactPreferenceOrder?: number;
  requestedChannel?: string;
  requestedChannelSupported?: boolean;
  unsupportedChannelRequest?: string;
  awaitingSupportedChannelConfirmation?: boolean;
  phone?: string;
  tariffInterest?: string;      // Базовый | Стандартный | Под ключ
  tariffConfirmed?: boolean;
  tariffCondition?: string;     // отдельное условие клиента, например «без ежемесячной оплаты»
  need?: string;                // краткая потребность (последний осмысленный запрос)
  objection?: string;
  callbackRequested?: boolean;
  callbackStatus: CallbackStatus;
  handoffStatus: HandoffStatus;
  awaitingContactType?: AwaitingContactType;
  handoffFingerprint?: string;
  sentHandoffFingerprint?: string;
  handoffSummary?: string;
  phoneAsked?: boolean;         // ассистент уже просил номер телефона
  purchaseIntent?: boolean;
  leadTemperature?: "COLD" | "WARM" | "HOT";
  transferReason?: string;
  nextStep?: string;
  state: ConversationState;
}

export const SRC_LABELS: Record<string, string> = {
  vk_personal: "Личные сообщения VK",
  tg_channel:  "Пост в Telegram-канале",
  vk_wall:     "Пост на стене VK",
  partner:     "Партнёрское размещение",
};

// ─── In-memory store (per session) ────────────────────────────────────────────
const store = new Map<string, LeadProfile>();
const MAX_SESSIONS = 500;

export function getProfile(sessionId: string): LeadProfile {
  let p = store.get(sessionId);
  if (!p) {
    p = createProfile();
    store.set(sessionId, p);
    // simple LRU-ish cleanup
    if (store.size > MAX_SESSIONS) {
      const oldest = store.keys().next().value;
      if (oldest) store.delete(oldest);
    }
  }
  return p;
}

function createProfile(): LeadProfile {
  return {
    state: "DISCOVERY",
    callbackStatus: "NONE",
    handoffStatus: "NOT_REQUIRED",
  };
}

export function resetProfile(sessionId: string): void {
  store.delete(sessionId);
}

// ─── Extraction heuristics ────────────────────────────────────────────────────

const PHONE_RE = /(?:\+7|\b8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}\b/;
const TG_HANDLE_RE = /@[a-zA-Z0-9_]{4,32}(?![a-zA-Z0-9_.])/;

// Явное согласие/просьба о звонке (аффирмативные формулировки)
const CALLBACK_PATTERNS = [
  /позвон(?:ите|и|ит|ят)\s+(?:мне|менеджер|пожалуйста)/i,
  /(?:лучше|хотя\s+лучше)\s+(?:мне\s+)?позвоните/i,
  /пусть\s+(?:менеджер\s+)?(?:пере)?звонит(?:\s+мне)?/i,
  /(?:позвонит|перезвонит)\s+менеджер/i,
  /перезвон/i,
  /созвон/i,
  /(?:хочу|давайте)\s+(?:поговорить|созвониться)\s+по\s+телефону/i,
  /(?:свяж|связаться|обсудить|поговорить)\S*\s+(?:со\s+мной\s+)?по\s+телефону/i,
  /свяжитесь\s+со\s+мной/i,
  /жду\s+(?:вашего\s+)?звонк/i,
  /хочу\s+.{0,30}(?:чтобы\s+мне\s+)?позвони/i,
  /можете\s+позвонить/i,
  /по\s+какому\s+номеру\s+(?:мне\s+)?позвон/i,
  /(?:дайте|подскажите)\s+(?:мне\s+)?номер/i,
];

// Отрицание — «не звоните», «без звонков», «не надо звонить»
const CALLBACK_NEGATION = /не\s+(?:надо\s+|нужно\s+)?(?:пере)?звон|не\s+звоните|без\s+звонк/i;

const TELEGRAM_PREFERENCE_PATTERNS = [
  /удобн\w*\s+(?:в|через)\s+(?:телеграм|telegram)/i,
  /(?:лучше|предпочитаю|давайте)\s+(?:напишите|пишите|свяжитесь|общаться|в\s+(?:телеграм|telegram)|через\s+(?:телеграм|telegram))/i,
  /(?:напишите|пишите|свяжитесь)\s+(?:(?:мне|со\s+мной)\s+)?(?:в|через)\s+(?:телеграм|telegram)/i,
  /хотя\s+(?:лучше\s+)?(?:напишите|пишите).{0,30}(?:телеграм|telegram)/i,
  /^(?:(?:тогда|хотя|нет|лучше|давайте|всё-таки)\s+)?(?:в\s+|через\s+)?(?:телеграм|telegram)[.!]?$/i,
];

const PHONE_PREFERENCE_PATTERNS = [
  /удобн\w*\s+(?:по|через)\s+телефон/i,
  /(?:лучше|предпочитаю)\s+(?:созвон|по\s+телефону|телефон)/i,
  /по\s+телефону/i,
  /^(?:телефон|звонок)$/i,
];

const UNSUPPORTED_CHANNELS: Array<{ label: string; pattern: RegExp; barePattern: RegExp }> = [
  {
    label: "VK",
    pattern: /(?:\bvk\b|(?:^|[\s,.;:!?])вк(?:$|[\s,.;:!?])|в\s*контакт(?:е|е)?|вконтакте)/i,
    barePattern: /^(?:(?:в|через)\s+)?(?:vk|вк|вконтакте)$/i,
  },
  {
    label: "WhatsApp",
    pattern: /whatsapp|ватсап|вацап/i,
    barePattern: /^(?:(?:в|через)\s+)?(?:whatsapp|ватсап|вацап)$/i,
  },
  {
    label: "Instagram",
    pattern: /instagram|инстаграм/i,
    barePattern: /^(?:(?:в|через)\s+)?(?:instagram|инстаграм(?:е)?)$/i,
  },
  {
    label: "email",
    pattern: /e-?mail|электронн\w*\s+почт|почт\w*\s+адрес|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
    barePattern: /^(?:(?:по|на|через)\s+)?(?:e-?mail|почта|электронн\w*\s+почт|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})$/i,
  },
];

const EXTERNAL_CONTACT_INTENT_RE = /найд(?:ите|ём|и)|поищ(?:ите|и)|ищ(?:ите|и)|напиш(?:ите|и)|свяж(?:итесь|ись)|позвон(?:ите|и)|пиш(?:ите|и)|профил\w*|контакт\w*|через|предпочитаю|удобн\w*|лучше/i;

const PURCHASE_PATTERNS = [
  /хочу\s+купить/i,
  /как\s+заказать/i,
  /давайте\s+оформ/i,
  /готов[а]?\s+купить/i,
  /беру\b/i,
  /оформля(?:йте|ем|ть)/i,
  /(?:хочу|готов[а]?|давайте)\s+(?:заключить|оформить)\s+договор/i,
  /(?:хочу|готов[а]?|давайте)\s+оплат/i,
  /как\s+оплатить/i,
  /(?:хочу|готов[а]?|давайте)\s+подключ/i,
  /как\s+подключиться/i,
  /(?:свяж(?:итесь|ись)|хочу\s+поговорить|соедините).{0,40}сотрудник/i,
  /оставлю\s+номер/i,
  /меня\s+устраивает/i,
];

const JUST_LOOKING_PATTERNS = [
  /просто\s+смотрю/i,
  /пока\s+смотрю/i,
  /ничего\s+не\s+планирую/i,
];

const PRICING_PATTERNS = [
  /тариф/i, /цен[аыу]/i, /стоимост/i, /сколько\s+стоит/i, /прайс/i,
];

const DEMO_PATTERNS = [
  /покаж/i, /демо/i, /пример\s+пост/i, /проверить\s+на\s+мо/i, /мой\s+материал/i,
];

const TARIFF_CONFIRMATION_PATTERNS = [
  /(?:выбираю|беру|оформ|подключайте|оплачиваю)/i,
  /хочу\s+(?:именно\s+)?(?:этот\s+)?(?:тариф|вариант|пакет)/i,
  /(?:этот|его)\s+(?:и\s+)?(?:беру|выбираю|оформляем)/i,
];

const NAME_ASK_RE = /как\s+(?:вас|тебя)\s+зовут|как\s+(?:к\s+вам|лучше)\s+обращаться/i;

export function extractName(text: string): string | undefined {
  // "меня зовут Коля", "зовут Коля" — явное представление; имя должно быть с заглавной буквы
  const m1 = text.match(/зовут\s+([А-ЯЁа-яё]{2,20})/i);
  if (m1 && /^[А-ЯЁ]/.test(m1[1]) && !isCommonWord(m1[1])) return capitalize(m1[1]);
  // "Я — Мария", "Я Мария" — имя строго с заглавной буквы (не «я хочу…», «я психолог»)
  const m2 = text.match(/^[Яя]\s*[-—,]?\s*([А-ЯЁ][а-яё]{1,20})(?![А-ЯЁа-яё])/);
  if (m2 && !isCommonWord(m2[1])) return m2[1];
  // одиночное слово с заглавной буквы (частый ответ на вопрос об имени)
  const trimmed = text.trim();
  if (/^[А-ЯЁ][а-яё]{1,20}$/.test(trimmed) && !isCommonWord(trimmed)) return trimmed;
  return undefined;
}

const COMMON_WORDS = new Set([
  "да", "нет", "привет", "здравствуйте", "спасибо", "хорошо", "ясно", "понятно",
  "телеграм", "телефон", "тариф", "базовый", "стандартный", "интересно", "ок", "окей",
  "добрый", "день", "вечер", "утро", "сколько", "цена", "почему", "какой", "какая",
  // глаголы/слова после «я …», которые не являются именем
  "хочу", "могу", "буду", "думаю", "ищу", "просто", "пока", "сейчас", "уже", "тоже",
  // профессии из ЦА — контекст, а не имя
  "психолог", "нутрициолог", "тренер", "эксперт", "коуч", "врач", "диетолог",
]);

function isCommonWord(w: string): boolean {
  return COMMON_WORDS.has(w.toLowerCase());
}

function capitalize(w: string): string {
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

function extractTariff(text: string): string | undefined {
  if (/под\s+ключ/i.test(text)) return "Под ключ";
  if (/стандарт/i.test(text)) return "Стандартный";
  if (/базов/i.test(text) || /за\s+20\s*0{3}|20\s*тыс/i.test(text)) return "Базовый";
  if (/за\s+40\s*0{3}|40\s*тыс/i.test(text)) return "Стандартный";
  if (/за\s+60\s*0{3}|60\s*тыс/i.test(text)) return "Под ключ";
  if (/(самый|наиболее)\s+деш[её]в|минимальн\w*\s+(?:тариф|вариант)|дешев\w*\s+(?:тариф|вариант)/i.test(text)) {
    return "Базовый";
  }
  return undefined;
}

function extractNameCandidate(text: string): string | undefined {
  const explicitName = extractName(text);
  if (explicitName) return explicitName;

  const candidate = text.trim().replace(/[.!]+$/g, "").replace(/\s+/g, " ");
  if (!candidate || candidate.length > 40 || candidate.includes("?") || PHONE_RE.test(candidate) || TG_HANDLE_RE.test(candidate)) {
    return undefined;
  }
  if (isCommonWord(candidate)) return undefined;
  if (
    CALLBACK_PATTERNS.some((pattern) => pattern.test(candidate))
    || PURCHASE_PATTERNS.some((pattern) => pattern.test(candidate))
    || PRICING_PATTERNS.some((pattern) => pattern.test(candidate))
    || /телеграм|telegram|телефон|психолог|нутрициолог|тренер|коуч|эксперт/i.test(candidate)
  ) {
    return undefined;
  }

  return candidate.split(/\s+/).length <= 3 ? candidate : undefined;
}

function isCallbackRequest(text: string): boolean {
  return !CALLBACK_NEGATION.test(text) && CALLBACK_PATTERNS.some((re) => re.test(text));
}

function isTelegramPreference(text: string): boolean {
  return TELEGRAM_PREFERENCE_PATTERNS.some((re) => re.test(text));
}

function extractUnsupportedChannelRequest(
  text: string,
  acceptsBareChannelChoice: boolean,
): string | undefined {
  const channel = UNSUPPORTED_CHANNELS.find((item) => item.pattern.test(text));
  if (!channel) return undefined;

  const normalizedText = text.trim().replace(/[.!]+$/g, "").trim();
  if (
    EXTERNAL_CONTACT_INTENT_RE.test(text)
    || (acceptsBareChannelChoice && channel.barePattern.test(normalizedText))
  ) {
    return channel.label;
  }
  return undefined;
}

function setHotLead(profile: LeadProfile): void {
  profile.leadTemperature = "HOT";
}

function restoreNonCallbackState(profile: LeadProfile): void {
  if (profile.purchaseIntent) {
    profile.state = "PURCHASE_INTENT";
  } else if (profile.state === "CALLBACK_REQUESTED" || profile.state === "HANDOFF") {
    profile.state = "DISCOVERY";
  }
}

function setContactPreference(profile: LeadProfile, preference: "Telegram" | "телефон"): void {
  if (profile.contactPreference && profile.contactPreference !== preference) {
    profile.handoffStatus = "NOT_REQUIRED";
    profile.handoffFingerprint = undefined;
    profile.sentHandoffFingerprint = undefined;
  }
  profile.contactPreference = preference;
  profile.requestedChannel = preference;
  profile.requestedChannelSupported = true;
  profile.unsupportedChannelRequest = undefined;
  profile.awaitingSupportedChannelConfirmation = false;
  profile.contactPreferenceOrder = (profile.contactPreferenceOrder ?? 0) + 1;
  if (preference === "Telegram" && profile.telegramContact) profile.contact = profile.telegramContact;
  if (preference === "телефон" && profile.phone) profile.contact = profile.phone;
}

function refreshHandoff(profile: LeadProfile): void {
  const preferredContact = profile.contactPreference === "Telegram"
    ? profile.telegramContact
    : profile.phone;
  const needsManager = (
    profile.callbackStatus === "REQUESTED"
    || profile.callbackStatus === "CONTACT_READY"
    || profile.purchaseIntent
  );

  if (profile.awaitingSupportedChannelConfirmation) {
    profile.awaitingContactType = undefined;
    profile.handoffStatus = "NOT_REQUIRED";
    profile.nextStep = "Получить подтверждение телефона или Telegram";
    return;
  }

  if (!needsManager) {
    profile.awaitingContactType = undefined;
    if (profile.handoffStatus !== "SENT") profile.handoffStatus = "NOT_REQUIRED";
    return;
  }

  if (!preferredContact) {
    profile.awaitingContactType = profile.contactPreference === "Telegram"
      ? "telegram"
      : profile.contactPreference === "телефон"
        ? "phone"
        : undefined;
    profile.nextStep = profile.awaitingContactType === "telegram"
      ? "Получить Telegram-контакт и передать запрос менеджеру"
      : profile.contactPreference === "телефон"
        ? "Получить номер телефона и передать запрос менеджеру"
        : "Уточнить, как связаться: по телефону или в Telegram";
    if (profile.handoffStatus !== "SENT") profile.handoffStatus = "NOT_REQUIRED";
    return;
  }

  profile.awaitingContactType = undefined;
  profile.contact = preferredContact;
  profile.handoffFingerprint = [
    profile.contactPreference ?? "не указан",
    preferredContact,
    profile.tariffInterest ?? "не определён",
    profile.tariffConfirmed ? "confirmed" : "interest",
    profile.purchaseIntent ? "purchase" : "callback",
  ].join("|");
  if (
    profile.handoffStatus !== "SENT"
    || profile.sentHandoffFingerprint !== profile.handoffFingerprint
  ) {
    profile.handoffStatus = "PENDING";
  }
  profile.state = "HANDOFF";
  profile.handoffSummary = [
    `Канал: ${profile.contactPreference ?? "не указан"}`,
    `Контакт: ${preferredContact}`,
    `Тариф: ${profile.tariffInterest ?? "не определён"}${profile.tariffConfirmed ? " (подтверждён)" : ""}`,
    `Намерение купить: ${profile.purchaseIntent ? "да" : "нет"}`,
  ].join("; ");
  profile.nextStep = profile.contactPreference === "Telegram"
    ? "Передать запрос менеджеру для связи в Telegram"
    : "Передать запрос менеджеру для связи по телефону";
}

export function markHandoffSent(profile: LeadProfile, handoffFingerprint?: string): void {
  if (
    profile.handoffStatus === "PENDING"
    && profile.handoffFingerprint
    && (!handoffFingerprint || handoffFingerprint === profile.handoffFingerprint)
  ) {
    profile.handoffStatus = "SENT";
    profile.sentHandoffFingerprint = profile.handoffFingerprint;
  }
}

/** Безопасный текст о статусе передачи, когда его нужно отдать без генерации модели. */
export function handoffStatusReply(profile: LeadProfile): string | undefined {
  if (!profile.contact || !profile.contactPreference) return undefined;

  if (profile.handoffStatus === "PENDING") {
    return profile.contactPreference === "Telegram"
      ? "Данные зафиксированы для передачи Андрею в Telegram."
      : "Данные зафиксированы для передачи Андрею по указанному номеру.";
  }

  if (profile.handoffStatus === "SENT") {
    return "Запрос передан Андрею для связи по указанному каналу.";
  }

  return undefined;
}

/** Обновляет профиль по одному сообщению пользователя. */
export function updateProfileFromMessage(profile: LeadProfile, userText: string): void {
  const text = userText.trim();
  if (!text) return;

  const callbackRequest = isCallbackRequest(text);
  const telegramPreference = isTelegramPreference(text) || Boolean(tgAfterCallback(profile, text, callbackRequest));
  // An explicit Telegram choice in the same message overrides an otherwise broad
  // "свяжитесь со мной" callback pattern.
  const effectiveCallbackRequest = callbackRequest && !telegramPreference;
  const purchaseIntent = PURCHASE_PATTERNS.some((re) => re.test(text));
  const acceptsBareChannelChoice = Boolean(
    profile.awaitingSupportedChannelConfirmation
    || (
      (profile.purchaseIntent || profile.callbackRequested)
      && (profile.phone || profile.telegramContact)
    ),
  );
  const unsupportedChannel = extractUnsupportedChannelRequest(text, acceptsBareChannelChoice);

  // Имя: принимаем короткий непустой ответ как вариант обращения, если это не другое намерение.
  if (!profile.name) {
    const name = extractNameCandidate(text);
    if (name) {
      profile.nameCandidate = name;
      profile.preferredName = name;
      profile.name = name;
    }
  }

  // Telegram-хэндл
  const tg = text.match(TG_HANDLE_RE);
  if (tg) {
    profile.telegramContact = tg[0];
    if (profile.awaitingContactType === "telegram") profile.awaitingContactType = undefined;
    if (!effectiveCallbackRequest) setContactPreference(profile, "Telegram");
  }

  // Телефон
  const phone = text.match(PHONE_RE);
  if (phone) {
    profile.phone = phone[0].replace(/[\s\-()]+/g, "");
    if (profile.awaitingContactType === "phone") profile.awaitingContactType = undefined;
    if (profile.callbackStatus === "REQUESTED" || !profile.contactPreference) {
      setContactPreference(profile, "телефон");
    }
  }

  // Предпочтение способа связи словами
  if (telegramPreference) {
    setContactPreference(profile, "Telegram");
    profile.callbackRequested = false;
    profile.callbackStatus = "CANCELLED";
    profile.transferReason = undefined;
    profile.nextStep = undefined;
    profile.handoffStatus = "NOT_REQUIRED";
    restoreNonCallbackState(profile);
  } else if (/телеграм|telegram|\bтг\b/i.test(text) && !callbackRequest && !phone && !profile.contactPreference) {
    setContactPreference(profile, "Telegram");
  } else if (PHONE_PREFERENCE_PATTERNS.some((re) => re.test(text)) && !phone) {
    setContactPreference(profile, "телефон");
  }

  // Интересующий тариф
  const tariff = extractTariff(text);
  if (tariff) profile.tariffInterest = tariff;
  const confirmsTariff = TARIFF_CONFIRMATION_PATTERNS.some((pattern) => pattern.test(text));
  const confirmsCurrentTariff = Boolean(
    profile.tariffInterest
    && /(?:этот|его)\s+(?:тариф|вариант|пакет)/i.test(text)
    && confirmsTariff,
  );
  if ((tariff && confirmsTariff) || confirmsCurrentTariff) {
    profile.tariffConfirmed = true;
  }
  if (/без\s+(?:обязательной\s+)?ежемесячн\w*\s+оплат|не\s+хоч\w*\s+(?:обязательн\w*\s+)?ежемесячн\w*\s+оплат/i.test(text)) {
    profile.tariffCondition = "не хочет обязательной ежемесячной оплаты";
  }

  if (purchaseIntent) {
    profile.purchaseIntent = true;
    setHotLead(profile);
    profile.state = "PURCHASE_INTENT";
  }

  if (unsupportedChannel) {
    profile.requestedChannel = unsupportedChannel;
    profile.requestedChannelSupported = false;
    profile.unsupportedChannelRequest = unsupportedChannel;
    profile.awaitingSupportedChannelConfirmation = true;
    profile.awaitingContactType = undefined;
    profile.handoffStatus = "NOT_REQUIRED";
    profile.handoffFingerprint = undefined;
    profile.sentHandoffFingerprint = undefined;
    profile.state = "AWAITING_SUPPORTED_CHANNEL_CONFIRMATION";
    profile.nextStep = "Уточнить, как связаться: по телефону или в Telegram";
    refreshHandoff(profile);
    return;
  }

  // Запрос звонка (с учётом отрицания: «не звоните» — не запрос)
  if (effectiveCallbackRequest) {
    profile.callbackRequested = true;
    profile.callbackStatus = "REQUESTED";
    setContactPreference(profile, "телефон");
    setHotLead(profile);
    profile.transferReason = profile.purchaseIntent
      ? "Клиент готов к покупке, хочет обсудить условия по телефону и передать вопрос менеджеру"
      : "Клиент запросил звонок менеджера";
    if (profile.phone) {
      profile.callbackStatus = "CONTACT_READY";
      profile.state = "HANDOFF";
      profile.handoffStatus = "PENDING";
      refreshHandoff(profile);
    } else {
      profile.state = "CALLBACK_REQUESTED";
      profile.awaitingContactType = "phone";
      profile.nextStep = "Получить номер телефона и передать запрос менеджеру";
    }
    return;
  }

  // Телефон, пришедший после запроса звонка, завершает передачу менеджеру.
  if (phone && profile.callbackRequested) {
    setContactPreference(profile, "телефон");
    profile.callbackStatus = "CONTACT_READY";
    profile.state = "HANDOFF";
    profile.leadTemperature = "HOT";
    profile.handoffStatus = "PENDING";
    refreshHandoff(profile);
    return;
  }

  refreshHandoff(profile);

  if (!purchaseIntent && profile.state !== "HANDOFF") {
    if (JUST_LOOKING_PATTERNS.some((re) => re.test(text))) profile.state = "JUST_LOOKING";
    else if (DEMO_PATTERNS.some((re) => re.test(text))) profile.state = "DEMO";
    else if (PRICING_PATTERNS.some((re) => re.test(text))) profile.state = "PRICING";
  }
}

/**
 * Telegram handle sent after a request for a call is an explicit switch of
 * communication channel. A handle in the same message as a call request does
 * not override that request.
 */
function tgAfterCallback(profile: LeadProfile, text: string, callbackRequest: boolean): boolean {
  return Boolean(profile.callbackRequested && !callbackRequest && TG_HANDLE_RE.test(text));
}

/** Пересобирает профиль из полной истории (устойчиво к рестартам сервера). */
export function rebuildProfileFromHistory(
  sessionId: string,
  history: Array<{ role: string; content?: string; text?: string }>,
  src?: string
): LeadProfile {
  const profile = createProfile();
  if (src) profile.channel = src;
  for (const m of history) {
    const text = m.content ?? m.text ?? "";
    if (!text) continue;
    if (m.role === "user") {
      updateProfileFromMessage(profile, text);
    } else if (m.role === "assistant") {
      if (!profile.phoneAsked && PHONE_ASK_RE.test(text)) {
        // ассистент уже просил номер — не просить повторно
        profile.phoneAsked = true;
      }
      if (!profile.nameClarificationAsked && NAME_ASK_RE.test(text)) {
        profile.nameClarificationAsked = true;
      }
    }
  }
  store.set(sessionId, profile);
  return profile;
}

// Ассистент просит номер телефона (для флага phoneAsked)
const PHONE_ASK_RE = /(напишите|укажите|оставьте|пришлите|нужен|подскажите|скажите)[^.?!]{0,60}(номер|телефон)|(номер|телефон)[^.?!]{0,40}(напишите|укажите|оставьте|пришлите|пожалуйста)/i;

const STATE_LABELS: Record<ConversationState, string> = {
  JUST_LOOKING: "просто смотрит",
  DISCOVERY: "знакомство / выяснение потребности",
  DEMO: "интересуется демонстрацией",
  PRICING: "обсуждение тарифов",
  PURCHASE_INTENT: "намерение купить",
  CALLBACK_REQUESTED: "запросил звонок",
  AWAITING_SUPPORTED_CHANNEL_CONFIRMATION: "ожидает выбора телефона или Telegram",
  HANDOFF: "данные зафиксированы для передачи менеджеру",
};

export function stateLabel(state: ConversationState): string {
  return STATE_LABELS[state];
}

/** Блок контекста для системного промпта. Только известные факты. */
export function buildLeadContext(profile: LeadProfile): string {
  const lines: string[] = [];
  if (profile.name) lines.push(`- Имя: ${profile.name}`);
  if (profile.nameCandidate && profile.nameCandidate !== profile.name) lines.push(`- Вариант имени: ${profile.nameCandidate}`);
  if (profile.preferredName) lines.push(`- Предпочтительное обращение: ${profile.preferredName}`);
  if (profile.channel) {
    lines.push(`- Канал обращения (CURRENT_CHANNEL): ${SRC_LABELS[profile.channel] ?? profile.channel}`);
  }
  if (profile.contact) lines.push(`- Контакт: ${profile.contact}`);
  if (profile.telegramContact && profile.telegramContact !== profile.contact) {
    lines.push(`- Дополнительный Telegram: ${profile.telegramContact}`);
  }
  if (profile.contactPreference) lines.push(`- Предпочтительный способ связи: ${profile.contactPreference}`);
  if (profile.unsupportedChannelRequest) {
    lines.push(`- Неподдерживаемый запрошенный канал: ${profile.unsupportedChannelRequest}`);
  }
  if (profile.phone) lines.push(`- Телефон: ${profile.phone}`);
  if (profile.tariffInterest) lines.push(`- Интересующий тариф: ${profile.tariffInterest}`);
  if (profile.tariffInterest) lines.push(`- Тариф подтверждён клиентом: ${profile.tariffConfirmed ? "да" : "нет (это только интерес)"}`);
  if (profile.tariffCondition) lines.push(`- Условие клиента: ${profile.tariffCondition}`);
  lines.push(`- Состояние диалога: ${profile.state} (${stateLabel(profile.state)})`);
  if (profile.leadTemperature) lines.push(`- Температура лида: ${profile.leadTemperature}`);
  if (profile.purchaseIntent) lines.push("- Коммерческое намерение: HOT / готовность к покупке");
  if (profile.awaitingSupportedChannelConfirmation) {
    lines.push("- Пользователь запросил неподдерживаемый канал. Не используй старый контакт автоматически; сообщи, что доступны только телефон и Telegram, и задай один вопрос о выборе.");
  }
  if (profile.awaitingContactType === "phone") {
    lines.push("- HOT-лид ожидает ТЕЛЕФОН: номер телефона ещё не указан. Задай только один короткий вопрос с просьбой прислать номер; не завершай диалог и не утверждай готовность заявки.");
  } else if (profile.awaitingContactType === "telegram") {
    lines.push("- HOT-лид ожидает TELEGRAM: @username ещё не указан. Задай только один короткий вопрос с просьбой прислать Telegram; не завершай диалог и не утверждай готовность заявки.");
  } else if (profile.purchaseIntent && !profile.contact) {
    lines.push("- HOT-лид без контакта: сначала уточни один предпочтительный канал — телефон или Telegram.");
  }
  lines.push(`- Статус звонка: ${profile.callbackStatus}`);
  lines.push(`- Статус передачи: ${profile.handoffStatus}`);
  if (profile.handoffSummary) lines.push(`- Краткое резюме передачи: ${profile.handoffSummary}`);
  if (profile.callbackRequested) {
    if (profile.phone) {
      lines.push(`- ЗАПРОШЕН ЗВОНОК: да (телефон уже есть: ${profile.phone} — НЕ проси номер)`);
    } else if (profile.phoneAsked) {
      lines.push(`- ЗАПРОШЕН ЗВОНОК: да (номер уже запрашивался, но клиент его не дал — номер всё ещё нужен; не считай заявку готовой и кратко напомни об этом)`);
    } else {
      lines.push(`- ЗАПРОШЕН ЗВОНОК: да (телефона ещё НЕТ — попроси номер, один раз)`);
    }
    if (profile.transferReason) lines.push(`- Причина передачи менеджеру: ${profile.transferReason}`);
    if (profile.nextStep) lines.push(`- Следующий шаг: ${profile.nextStep}`);
  } else if (profile.contactPreference === "Telegram" && !profile.telegramContact) {
    lines.push("- Telegram выбран, но @username ещё не указан — запроси его, не обещай, что менеджер уже написал");
  }

  if (lines.length === 0) return "";
  return `\n\n--- ИЗВЕСТНО О КЛИЕНТЕ (не спрашивай это повторно!) ---\n${lines.join("\n")}\n--- КОНЕЦ ДАННЫХ О КЛИЕНТЕ ---`;
}
