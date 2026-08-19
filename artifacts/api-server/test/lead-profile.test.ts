import assert from "node:assert/strict";
import test from "node:test";

import {
  extractName,
  handoffStatusReply,
  markHandoffSent,
  rebuildProfileFromHistory,
  updateProfileFromMessage,
  type LeadProfile,
} from "../src/lib/lead-profile.ts";

function profile(): LeadProfile {
  return { state: "DISCOVERY", callbackStatus: "NONE", handoffStatus: "NOT_REQUIRED" };
}

test("extractName recognizes explicit introductions and standalone names", () => {
  assert.equal(extractName("Меня зовут Коля"), "Коля");
  assert.equal(extractName("Я — Мария"), "Мария");
  assert.equal(extractName("Алексей"), "Алексей");
});

test("extractName does not mistake ordinary phrases for a name", () => {
  assert.equal(extractName("Я хочу узнать цену"), undefined);
  assert.equal(extractName("Я психолог"), undefined);
  assert.equal(extractName("привет"), undefined);
});

test("updateProfileFromMessage extracts name and Telegram contact", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Меня зовут Коля, мой телеграм @kolya_test");

  assert.equal(lead.name, "Коля");
  assert.equal(lead.contact, "@kolya_test");
  assert.equal(lead.contactPreference, "Telegram");
  assert.equal(lead.callbackStatus, "NONE");
  assert.equal(lead.state, "DISCOVERY");
});

test("updateProfileFromMessage extracts and normalizes a phone number", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Мой номер: +7 (926) 123-45-67");

  assert.equal(lead.phone, "+79261234567");
  assert.equal(lead.contact, "+79261234567");
  assert.equal(lead.contactPreference, "телефон");
});

test("updateProfileFromMessage records tariff interest", () => {
  const cases: Array<[string, string]> = [
    ["Мне интересен базовый тариф", "Базовый"],
    ["Расскажите про стандартный", "Стандартный"],
    ["Нужен вариант под ключ", "Под ключ"],
    ["Сколько стоит пакет за 40 тыс?", "Стандартный"],
  ];

  for (const [message, expectedTariff] of cases) {
    const lead = profile();
    updateProfileFromMessage(lead, message);
    assert.equal(lead.tariffInterest, expectedTariff, message);
  }
});

test("tariff interest does not become a confirmed choice without explicit confirmation", () => {
  const lead = profile();
  updateProfileFromMessage(lead, "Расскажите про стандартный тариф");

  assert.equal(lead.tariffInterest, "Стандартный");
  assert.notEqual(lead.tariffConfirmed, true);

  updateProfileFromMessage(lead, "Беру Стандартный, давайте оформлять");
  assert.equal(lead.tariffConfirmed, true);
});

test("keeps a short unusual answer as a name candidate", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Тестик");

  assert.equal(lead.nameCandidate, "Тестик");
  assert.equal(lead.preferredName, "Тестик");
  assert.equal(lead.name, "Тестик");
});

test("affirmative callback request sets callback state", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Перезвоните мне, пожалуйста");

  assert.equal(lead.callbackRequested, true);
  assert.equal(lead.state, "CALLBACK_REQUESTED");
  assert.equal(lead.callbackStatus, "REQUESTED");
  assert.equal(lead.awaitingContactType, "phone");
});

test("a non-contact reply does not complete a hot callback lead", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Перезвоните мне, пожалуйста");
  updateProfileFromMessage(lead, "Хорошо");

  assert.equal(lead.awaitingContactType, "phone");
  assert.equal(lead.handoffStatus, "NOT_REQUIRED");
  assert.notEqual(lead.handoffStatus, "SENT");
});

test("callback negations do not create a callback request", () => {
  const messages = [
    "Я хочу узнать цену, но не звоните мне",
    "Без звонков, пожалуйста",
    "Не надо перезванивать",
  ];

  for (const message of messages) {
    const lead = profile();
    updateProfileFromMessage(lead, message);
    assert.notEqual(lead.callbackRequested, true, message);
    assert.notEqual(lead.state, "CALLBACK_REQUESTED", message);
  }
});

test("asking about a phone does not count as a callback request", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Можно узнать по телефону?");

  assert.equal(lead.contactPreference, "телефон");
  assert.notEqual(lead.callbackRequested, true);
  assert.notEqual(lead.state, "CALLBACK_REQUESTED");
});

test("last explicit Telegram preference cancels a callback request", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Перезвоните мне, пожалуйста");
  updateProfileFromMessage(lead, "Нет, лучше напишите в Telegram, мой @test_contact");

  assert.equal(lead.callbackRequested, false);
  assert.equal(lead.callbackStatus, "CANCELLED");
  assert.equal(lead.contactPreference, "Telegram");
  assert.equal(lead.contact, "@test_contact");
  assert.equal(lead.handoffStatus, "NOT_REQUIRED");
});

test("purchase intent with a contact creates pending handoff and only becomes sent after confirmation", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Хочу заключить договор, свяжитесь со мной в Telegram @test_contact");

  assert.equal(lead.purchaseIntent, true);
  assert.equal(lead.leadTemperature, "HOT");
  assert.equal(lead.handoffStatus, "PENDING");

  markHandoffSent(lead);
  assert.equal(lead.handoffStatus, "SENT");
});

test("handoff status replies are deterministic and do not promise a future action", () => {
  const lead = profile();
  updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");

  assert.equal(
    handoffStatusReply(lead),
    "Данные зафиксированы для передачи Андрею по указанному номеру.",
  );

  markHandoffSent(lead);
  assert.equal(
    handoffStatusReply(lead),
    "Запрос передан Андрею для связи по указанному каналу.",
  );
});

test("handoff status replies require a supported contact", () => {
  const lead = profile();
  updateProfileFromMessage(lead, "Хочу заключить договор");

  assert.equal(handoffStatusReply(lead), undefined);
});

test("commercial information questions do not turn an existing contact into a hot handoff", () => {
  const questions = [
    "Есть обязательная ежемесячная оплата?",
    "Есть отдельная поддержка?",
    "Можно использовать самостоятельный хостинг?",
    "Какие сотрудники помогают с настройкой?",
  ];

  for (const question of questions) {
    const lead = profile();
    updateProfileFromMessage(lead, "Мой номер +7 926 111 22 33");
    updateProfileFromMessage(lead, question);

    assert.notEqual(lead.purchaseIntent, true, question);
    assert.equal(lead.handoffStatus, "NOT_REQUIRED", question);
    assert.notEqual(lead.state, "HANDOFF", question);
  }
});

test("only explicit purchase or manager-contact wording creates a purchase handoff", () => {
  const messages = [
    "Хочу оплатить тариф, мой номер +7 926 111 22 33",
    "Давайте подключаться, мой номер +7 926 111 22 33",
    "Хочу заключить договор, мой номер +7 926 111 22 33",
    "Свяжитесь со мной, нужен сотрудник, мой номер +7 926 111 22 33",
  ];

  for (const message of messages) {
    const lead = profile();
    updateProfileFromMessage(lead, message);

    assert.equal(lead.purchaseIntent, true, message);
    assert.equal(lead.handoffStatus, "PENDING", message);
  }
});

test("a hot Telegram lead waits for the Telegram contact before handoff", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Хочу заключить договор, лучше напишите в Telegram");

  assert.equal(lead.leadTemperature, "HOT");
  assert.equal(lead.contactPreference, "Telegram");
  assert.equal(lead.awaitingContactType, "telegram");
  assert.equal(lead.handoffStatus, "NOT_REQUIRED");

  updateProfileFromMessage(lead, "Мой Telegram @current_contact");

  assert.equal(lead.awaitingContactType, undefined);
  assert.equal(lead.handoffStatus, "PENDING");
});

test("an unsupported channel blocks automatic handoff through an older phone", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");
  assert.equal(lead.handoffStatus, "PENDING");

  updateProfileFromMessage(lead, "Найдите меня в VK");

  assert.equal(lead.phone, "+79261112233");
  assert.equal(lead.unsupportedChannelRequest, "VK");
  assert.equal(lead.awaitingSupportedChannelConfirmation, true);
  assert.equal(lead.handoffStatus, "NOT_REQUIRED");
  assert.equal(lead.state, "AWAITING_SUPPORTED_CHANNEL_CONFIRMATION");
});

test("a supported channel must be explicitly reconfirmed after an unsupported request", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");
  updateProfileFromMessage(lead, "Найдите меня в WhatsApp");
  updateProfileFromMessage(lead, "Телефон");

  assert.equal(lead.awaitingSupportedChannelConfirmation, false);
  assert.equal(lead.contactPreference, "телефон");
  assert.equal(lead.handoffStatus, "PENDING");
});

test("a request to find a social profile is never recorded as a contact", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Поищите меня в Instagram");

  assert.equal(lead.telegramContact, undefined);
  assert.equal(lead.phone, undefined);
  assert.equal(lead.unsupportedChannelRequest, "Instagram");
  assert.equal(lead.awaitingSupportedChannelConfirmation, true);
});

test("callback-like requests for unsupported channels never reuse an older phone", () => {
  const cases: Array<[string, string]> = [
    ["VK", "Свяжитесь со мной в VK"],
    ["WhatsApp", "Позвоните мне в WhatsApp"],
    ["Instagram", "Свяжитесь со мной в Instagram"],
    ["email", "Свяжитесь со мной по email"],
  ];

  for (const [channel, message] of cases) {
    const lead = profile();
    updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");
    updateProfileFromMessage(lead, message);

    assert.equal(lead.unsupportedChannelRequest, channel, message);
    assert.equal(lead.awaitingSupportedChannelConfirmation, true, message);
    assert.equal(lead.handoffStatus, "NOT_REQUIRED", message);
    assert.notEqual(lead.state, "HANDOFF", message);
  }
});

test("callback-like requests for unsupported channels never reuse an older Telegram contact", () => {
  const lead = profile();
  updateProfileFromMessage(lead, "Хочу заключить договор, напишите в Telegram @first_contact");
  assert.equal(lead.handoffStatus, "PENDING");

  updateProfileFromMessage(lead, "Свяжитесь со мной в WhatsApp");

  assert.equal(lead.telegramContact, "@first_contact");
  assert.equal(lead.awaitingSupportedChannelConfirmation, true);
  assert.equal(lead.handoffStatus, "NOT_REQUIRED");
});

test("an email address is not mistaken for a Telegram handle", () => {
  const lead = profile();
  updateProfileFromMessage(lead, "Хочу заключить договор, свяжитесь со мной по адресу ivan@example.com");

  assert.equal(lead.telegramContact, undefined);
  assert.equal(lead.unsupportedChannelRequest, "email");
  assert.equal(lead.awaitingSupportedChannelConfirmation, true);
});

test("bare unsupported choices remain blocked while awaiting a supported channel", () => {
  const cases: Array<[string, string]> = [
    ["VK", "VK"],
    ["VK", "ВК"],
    ["WhatsApp", "WhatsApp"],
    ["Instagram", "Instagram"],
    ["email", "email"],
  ];

  for (const [channel, choice] of cases) {
    const lead = profile();
    updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");
    updateProfileFromMessage(lead, "Найдите меня в VK");
    updateProfileFromMessage(lead, choice);

    assert.equal(lead.unsupportedChannelRequest, channel, choice);
    assert.equal(lead.awaitingSupportedChannelConfirmation, true, choice);
    assert.equal(lead.handoffStatus, "NOT_REQUIRED", choice);
    assert.notEqual(lead.state, "HANDOFF", choice);
  }
});

test("a first bare unsupported channel choice invalidates an existing phone handoff", () => {
  const cases: Array<[string, string]> = [
    ["VK", "VK"],
    ["VK", "ВК"],
    ["WhatsApp", "WhatsApp"],
    ["Instagram", "Instagram"],
    ["email", "email"],
  ];

  for (const [channel, choice] of cases) {
    const lead = profile();
    updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");
    updateProfileFromMessage(lead, choice);

    assert.equal(lead.unsupportedChannelRequest, channel, choice);
    assert.equal(lead.awaitingSupportedChannelConfirmation, true, choice);
    assert.equal(lead.handoffStatus, "NOT_REQUIRED", choice);
    assert.notEqual(lead.state, "HANDOFF", choice);
  }
});

test("a first bare unsupported channel choice invalidates an existing Telegram handoff", () => {
  const lead = profile();
  updateProfileFromMessage(lead, "Хочу заключить договор, напишите в Telegram @first_contact");
  updateProfileFromMessage(lead, "WhatsApp");

  assert.equal(lead.awaitingSupportedChannelConfirmation, true);
  assert.equal(lead.handoffStatus, "NOT_REQUIRED");
  assert.notEqual(lead.state, "HANDOFF");
});

test("concise prepositional unsupported channel choices invalidate an existing handoff", () => {
  const cases: Array<[string, string]> = [
    ["VK", "в VK"],
    ["WhatsApp", "в WhatsApp"],
    ["Instagram", "В Инстаграме"],
    ["email", "по email"],
  ];

  for (const [channel, choice] of cases) {
    for (const contact of ["phone", "telegram"] as const) {
      const lead = profile();
      if (contact === "phone") {
        updateProfileFromMessage(lead, "Хочу заключить договор, мой номер +7 926 111 22 33");
      } else {
        updateProfileFromMessage(lead, "Хочу заключить договор, напишите в Telegram @first_contact");
      }
      updateProfileFromMessage(lead, choice);

      assert.equal(lead.unsupportedChannelRequest, channel, `${contact}: ${choice}`);
      assert.equal(lead.awaitingSupportedChannelConfirmation, true, `${contact}: ${choice}`);
      assert.equal(lead.handoffStatus, "NOT_REQUIRED", `${contact}: ${choice}`);
      assert.notEqual(lead.state, "HANDOFF", `${contact}: ${choice}`);
    }
  }
});

test("a changed contact after sent handoff creates a new pending handoff", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Хочу заключить договор, свяжитесь со мной в Telegram @first_contact");
  const firstFingerprint = lead.handoffFingerprint;
  markHandoffSent(lead, firstFingerprint);
  assert.equal(lead.handoffStatus, "SENT");

  updateProfileFromMessage(lead, "Лучше связаться по телефону, номер +7 926 555 44 33");

  assert.equal(lead.contactPreference, "телефон");
  assert.equal(lead.contact, "+79265554433");
  assert.equal(lead.handoffStatus, "PENDING");
  assert.notEqual(lead.handoffFingerprint, firstFingerprint);
});

test("a mismatched durable handoff fingerprint never marks a new handoff as sent", () => {
  const lead = profile();

  updateProfileFromMessage(lead, "Хочу заключить договор, свяжитесь со мной в Telegram @current_contact");
  markHandoffSent(lead, "Telegram|@old_contact|Стандартный|interest|purchase");

  assert.equal(lead.handoffStatus, "PENDING");
});

test("rebuilding a conversation preserves facts and state progression", () => {
  const lead = rebuildProfileFromHistory("test-profile", [
    { role: "user", text: "Меня зовут Ольга" },
    { role: "user", text: "Мне интересен стандартный тариф" },
    { role: "assistant", text: "Напишите, пожалуйста, номер телефона" },
    { role: "user", text: "Перезвоните мне, номер 8 926 111 22 33" },
  ]);

  assert.equal(lead.name, "Ольга");
  assert.equal(lead.tariffInterest, "Стандартный");
  assert.equal(lead.phone, "89261112233");
  assert.equal(lead.phoneAsked, true);
  assert.equal(lead.callbackRequested, true);
  assert.equal(lead.callbackStatus, "CONTACT_READY");
  assert.equal(lead.handoffStatus, "PENDING");
  assert.equal(lead.state, "HANDOFF");
});