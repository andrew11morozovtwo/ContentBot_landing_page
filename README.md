# ContentBot Landing — AI-консультант для лендинга

Маркетинговый лендинг с встроенным AI-чат-консультантом. Посетитель общается с AI, который рассказывает о продукте, отвечает на вопросы и собирает контакт. После завершения диалога владелец получает email-отчёт с анализом разговора.

---

## Демо

![ContentBot AI Consultant](attached_assets/contentbot-screenshot.png)

*AI-консультант открывается по кнопке на лендинге, ведёт диалог и присылает отчёт на почту*

---

## Стек

| Слой | Технологии |
|------|-----------|
| **Frontend** | React, Vite, TypeScript, Tailwind CSS, Framer Motion, Wouter, TanStack Query, Radix UI |
| **Backend** | Node.js, Express 5, TypeScript, Drizzle ORM, PostgreSQL |
| **AI** | OpenAI GPT-4o (через ProxyAPI) |
| **Email** | Resend |
| **Монорепо** | pnpm workspaces |

---

## Структура проекта

```
/
├── artifacts/
│   ├── api-server/          # Express API — чат, база знаний, email-отчёты
│   │   ├── src/
│   │   │   ├── routes/
│   │   │   │   ├── chat.ts      # /api/chat, /api/chat/reset, /api/chat/session-report
│   │   │   │   ├── admin.ts     # Загрузка базы знаний, управление тестами
│   │   │   │   └── tester.ts    # Автоматический тестировщик чата
│   │   │   └── lib/
│   │   │       ├── knowledge-base.ts  # RAG-поиск по базе знаний
│   │   │       └── chat-db.ts         # Логирование сессий в JSONL
│   │   └── data/
│   │       └── knowledge_base.txt     # База знаний (текст о продукте)
│   │
│   └── contentbot-landing/  # React SPA — лендинг + AI-чат
│       └── src/
│           ├── components/
│           │   └── ai-consultant.tsx  # Чат-виджет
│           └── pages/
│               ├── home.tsx           # Лендинг
│               └── tester.tsx         # Страница ручного тестирования
│
└── lib/
    ├── api-spec/            # OpenAPI спецификация
    ├── api-zod/             # Zod-схемы (генерируются из OpenAPI)
    ├── api-client-react/    # React Query хуки (генерируются из OpenAPI)
    └── db/                  # Drizzle schema, конфиг PostgreSQL
```

---

## Как работает AI-консультант

1. Посетитель нажимает кнопку → открывается чат-виджет
2. AI приветствует и спрашивает имя и контакт (Telegram / телефон)
3. AI отвечает на вопросы, опираясь на базу знаний продукта (RAG)
4. При закрытии чата — POST `/api/chat/session-report`:
   - GPT-4o анализирует транскрипт
   - Формируется HTML-отчёт: имя, контакт, потребности, уровень интереса, рекомендация
   - Письмо отправляется владельцу через Resend

---

## Переменные окружения

Создайте следующие секреты в настройках проекта (Replit Secrets или `.env`):

| Переменная | Где используется | Описание |
|------------|-----------------|----------|
| `RESEND_API_KEY` | api-server | API-ключ [Resend](https://resend.com) для отправки email |
| `SESSION_SECRET` | api-server | Секрет для подписи сессий Express |
| `TESTER_PASSWORD` | api-server | Пароль для доступа к `/tester` |
| `DATABASE_URL` | lib/db | Строка подключения PostgreSQL |

Ключ ProxyAPI (OpenAI-совместимый прокси) не хранится на сервере — пользователь вводит его в настройках виджета, и он сохраняется в `localStorage`.

---

## Запуск

### Требования
- Node.js ≥ 20
- pnpm ≥ 9
- PostgreSQL

### Установка зависимостей

```bash
pnpm install
```

### База данных

```bash
pnpm --filter @workspace/db drizzle-kit push
```

### Разработка

Запустить API и лендинг параллельно:

```bash
# API (порт 8080)
pnpm --filter @workspace/api-server run dev

# Лендинг (порт 22824)
pnpm --filter @workspace/contentbot-landing run dev
```

### Продакшн

```bash
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/contentbot-landing run build
```

---

## База знаний

Текстовый файл `artifacts/api-server/data/knowledge_base.txt` — основной источник знаний AI об ашем продукте. Редактируйте его напрямую или загружайте через `/admin` интерфейс.

AI использует простой RAG: при каждом вопросе из базы извлекаются релевантные чанки и передаются в контекст GPT-4o.

---

## Страница тестирования `/tester`

Защищена паролем (`TESTER_PASSWORD`). Позволяет:
- Запускать автоматические тест-сессии чата
- Просматривать результаты по каждому вопросу
- Видеть логи ошибок

---

## Email-отчёт

Пример отчёта, который приходит после завершения диалога:

```
📋 Отчёт о диалоге с посетителем

👤 Посетитель
— Имя: Мария
— Контакт: @maria_tg
— Профессия: нутрициолог, ведёт Telegram-канал 2 года

💬 О чём спрашивал
— Как ContentBot помогает с контентом для нутрициологов
— Сколько стоит, есть ли пробный период

🎯 Потребности
— Автоматизация постов, экономия времени

📊 Уровень интереса: Высокий
✅ Рекомендация: Предложить демо-доступ
```

---

## Лицензия

MIT
