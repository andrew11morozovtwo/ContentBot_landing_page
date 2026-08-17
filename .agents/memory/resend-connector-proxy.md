---
name: Resend connector proxy bug
description: Replit connector proxy не работает с Resend — возвращает "API key is invalid". Правильное решение — resend npm SDK напрямую.
---

# Resend connector proxy не работает

## Проблема
`connectors.proxy("resend", "/emails", ...)` всегда возвращает `{"statusCode":400,"name":"validation_error","message":"API key is invalid"}` даже с:
- Свежим identity токеном из `replit identity create`
- Заголовком `Connection-Id: conn_resend_...`
- Пересозданием `new ReplitConnectors()` на каждый запрос

**Why:** Replit connector proxy не инжектирует Resend API key для этого воркспейса. Баг платформы, не кода.

## Решение
Использовать `resend` npm пакет напрямую:
```ts
import { Resend } from "resend";
const resend = new Resend(process.env.RESEND_API_KEY);
const { data, error } = await resend.emails.send({ from, to, subject, html });
```

API ключ хранится в Replit секрете `RESEND_API_KEY`.

**How to apply:** При любой задаче отправки email через Resend — не использовать `@replit/connectors-sdk` для Resend, сразу использовать `resend` npm SDK с секретом.
