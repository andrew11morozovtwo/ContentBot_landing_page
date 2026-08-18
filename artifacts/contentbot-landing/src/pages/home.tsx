import { useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { AiConsultant } from "@/components/ai-consultant";
import { 
  Accordion, 
  AccordionContent, 
  AccordionItem, 
  AccordionTrigger 
} from "@/components/ui/accordion";
import { 
  MessageSquare, 
  Settings, 
  Send, 
  CheckCircle2, 
  Sparkles,
  ArrowRight,
  TrendingUp,
  Brain,
  Dumbbell
} from "lucide-react";

const TELEGRAM_URL = "https://t.me/andrew7812";

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: "easeOut" } }
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.15
    }
  }
};

export default function Home() {
  const [consultantOpen, setConsultantOpen] = useState(false);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background font-sans overflow-x-hidden selection:bg-primary/20">
      <AiConsultant open={consultantOpen} onClose={() => setConsultantOpen(false)} />
      
      {/* 1. Header */}
      <header className="fixed top-0 w-full z-50 bg-background/80 backdrop-blur-md border-b border-border/50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2">
            <span className="font-bold text-foreground text-sm sm:text-base">ContentBot</span>
            <span className="hidden sm:inline text-muted-foreground/40">·</span>
            <span className="text-xs sm:text-sm text-muted-foreground hidden sm:block">AI-бот для контента экспертов</span>
          </div>
          <a 
            href={TELEGRAM_URL} 
            target="_blank" 
            rel="noopener noreferrer"
            className="text-sm font-medium text-primary hover:text-primary/80 transition-colors flex items-center gap-1.5"
          >
            Telegram: @andrew7812
          </a>
        </div>
      </header>

      <main className="flex-1 pt-16">
        
        {/* 2. Hero */}
        <section className="relative pt-24 pb-20 md:pt-36 md:pb-32 px-4 sm:px-6 overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/5 via-background to-background -z-10" />
          
          <div className="max-w-4xl mx-auto text-center">
            <motion.div
              initial="hidden"
              animate="visible"
              variants={staggerContainer}
            >
              <motion.h1 
                variants={fadeUp}
                className="text-4xl sm:text-5xl md:text-7xl font-extrabold tracking-tight text-foreground leading-[1.1] mb-8"
              >
                Бот для создания постов в Telegram и соцсетях для экспертов
              </motion.h1>
              
              <motion.p 
                variants={fadeUp}
                className="text-lg sm:text-xl text-muted-foreground leading-relaxed max-w-3xl mx-auto mb-10"
              >
                ContentBot — Telegram‑бот для нутрициологов, психологов и фитнес‑экспертов, который превращает ваши тезисы и лонгриды в серию постов для прогрева и продаж консультаций. Вы даёте мысли и наброски — бот за 5–10 минут упаковывает их в готовые посты, чек‑листы и вопросы, которые ведут людей к вам на консультацию.
              </motion.p>
              
              <motion.div variants={fadeUp}>
                <Button
                  size="lg"
                  className="rounded-full shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all duration-300"
                  onClick={() => setConsultantOpen(true)}
                  data-testid="button-open-consultant"
                >
                  <Sparkles className="mr-2 w-5 h-5" />
                  Включить AI консультанта
                </Button>
              </motion.div>
            </motion.div>
          </div>
        </section>

        {/* 3. How it works */}
        <section className="py-20 bg-muted/30 border-y border-border/50 px-4 sm:px-6">
          <div className="max-w-6xl mx-auto">
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="text-center mb-16"
            >
              <h2 className="text-3xl md:text-4xl font-bold text-foreground">Как работает бот для упаковки контента в Telegram</h2>
            </motion.div>
            
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={staggerContainer}
              className="grid grid-cols-1 md:grid-cols-3 gap-8 relative"
            >
              <div className="hidden md:block absolute top-12 left-[15%] right-[15%] h-px bg-border -z-10" />
              
              {[
                {
                  icon: MessageSquare,
                  title: "Вы даёте основу",
                  text: "Отправляете боту лонгрид, набор тезисов или структуру поста для Telegram / Instagram / других соцсетей."
                },
                {
                  icon: Settings,
                  title: "Бот упаковывает, вы дополняете",
                  text: "Бот собирает серию постов, краткую выжимку, чек‑лист и вопросы для аудитории. Вы правите формулировки и добавляете нюансы — контент остаётся в вашем стиле."
                },
                {
                  icon: Send,
                  title: "Публикуете",
                  text: "Готовые посты уходят в Telegram‑канал или другую соцсеть, а вы экономите часы на ручной упаковке контента."
                }
              ].map((step, i) => (
                <motion.div key={i} variants={fadeUp} className="flex flex-col items-center text-center">
                  <div className="w-16 h-16 rounded-2xl bg-background border border-border shadow-sm flex items-center justify-center mb-6 text-primary relative">
                    <step.icon className="w-8 h-8" strokeWidth={1.5} />
                    <span className="absolute -top-3 -right-3 w-6 h-6 bg-foreground text-background text-xs font-bold rounded-full flex items-center justify-center">
                      {i + 1}
                    </span>
                  </div>
                  <h3 className="text-xl font-bold mb-3">{step.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">{step.text}</p>
                </motion.div>
              ))}
            </motion.div>
          </div>
        </section>

        {/* 4. For whom */}
        <section className="py-24 px-4 sm:px-6">
          <div className="max-w-4xl mx-auto">
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="text-center mb-16"
            >
              <h2 className="text-3xl md:text-4xl font-bold text-foreground">Для кого этот бот</h2>
            </motion.div>
            
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={staggerContainer}
              className="space-y-6"
            >
              {[
                {
                  icon: TrendingUp,
                  text: "Нутрициологи — чтобы регулярно объяснять питание, разбирать БАДы и протоколы, не тратя часы на написание постов."
                },
                {
                  icon: Brain,
                  text: "Психологи и эксперты по привычкам — чтобы превращать знания о пищевом поведении, энергии и стрессе в серию постов, которые ведут к консультации."
                },
                {
                  icon: Dumbbell,
                  text: "Фитнес‑эксперты — чтобы системно публиковать тренировки, режим и мотивацию без ночных дописок и провалов в контенте."
                }
              ].map((item, i) => (
                <motion.div 
                  key={i} 
                  variants={fadeUp} 
                  className="p-6 md:p-8 rounded-2xl bg-card border border-border shadow-sm flex flex-col sm:flex-row gap-6 items-start hover:shadow-md transition-shadow"
                >
                  <div className="p-3 bg-primary/10 rounded-xl text-primary shrink-0">
                    <item.icon className="w-6 h-6" />
                  </div>
                  <p className="text-lg text-card-foreground leading-relaxed">
                    {item.text}
                  </p>
                </motion.div>
              ))}
            </motion.div>
          </div>
        </section>

        {/* 5. Cases */}
        <section className="py-24 bg-muted/30 border-y border-border/50 px-4 sm:px-6">
          <div className="max-w-6xl mx-auto">
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="text-center mb-16"
            >
              <h2 className="text-3xl md:text-4xl font-bold text-foreground mb-4">Примеры (кейсы)</h2>
              <p className="text-lg text-muted-foreground max-w-2xl mx-auto">Как эксперты превращают один лонгрид в серию постов, чек‑лист и вопросы</p>
            </motion.div>
            
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={staggerContainer}
              className="grid grid-cols-1 md:grid-cols-3 gap-6"
            >
              {[
                {
                  title: "Нутрициолог 🍎",
                  before: "3–4 часа на пост, 1–2 публикации в неделю.",
                  after: "за 20 минут — 5 постов, чек‑лист и вопросы для сторис.",
                  result: "регулярный контент, больше заявок на разбор рациона."
                },
                {
                  title: "Психолог / эксперт по привычкам 🧠",
                  before: "идеи есть, но нет времени и структуры.",
                  after: "из одного лонгрида — 4 поста, чек‑лист и вопросы для вовлечения.",
                  result: "серия постов приводит клиентов на консультацию."
                },
                {
                  title: "Фитнес‑эксперт 🏋️",
                  before: "посты про тренировки и режим выходили хаотично.",
                  after: "за вечер — план постов на неделю + чек‑лист.",
                  result: "стабильный контент, больше сохранений и заявок на ведение."
                }
              ].map((card, i) => (
                <motion.div 
                  key={i} 
                  variants={fadeUp} 
                  className="p-6 md:p-8 rounded-2xl bg-card border border-border shadow-sm flex flex-col hover:border-primary/30 transition-colors"
                >
                  <h3 className="text-xl font-bold mb-6 pb-4 border-b border-border text-foreground">{card.title}</h3>
                  <ul className="space-y-4 flex-1">
                    <li className="text-sm">
                      <span className="block font-semibold text-muted-foreground uppercase tracking-wider text-xs mb-1">Было</span>
                      <span className="text-card-foreground">{card.before}</span>
                    </li>
                    <li className="text-sm">
                      <span className="block font-semibold text-primary uppercase tracking-wider text-xs mb-1">Стало</span>
                      <span className="text-card-foreground">{card.after}</span>
                    </li>
                    <li className="text-sm">
                      <span className="block font-semibold text-foreground uppercase tracking-wider text-xs mb-1">Результат</span>
                      <span className="text-card-foreground font-medium">{card.result}</span>
                    </li>
                  </ul>
                </motion.div>
              ))}
            </motion.div>
          </div>
        </section>

        {/* 6. Pricing */}
        <section className="py-24 px-4 sm:px-6">
          <div className="max-w-6xl mx-auto">
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="text-center mb-16"
            >
              <h2 className="text-3xl md:text-4xl font-bold text-foreground mb-8">Что вы получаете</h2>
              
              {/* Feature list */}
              <div className="inline-flex flex-col items-start bg-muted/40 rounded-2xl p-6 md:p-8 border border-border/50 text-left mx-auto">
                {[
                  "Серия постов из ваших тезисов и лонгридов",
                  "Краткая выжимка / саммари",
                  "Чек‑лист для аудитории",
                  "Вопросы для вовлечения (комментарии, сторис)",
                  "Настройка под ваш бренд‑тон и нишу"
                ].map((feature, i) => (
                  <div key={i} className="flex items-center gap-3 py-2">
                    <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
                    <span className="text-foreground font-medium">{feature}</span>
                  </div>
                ))}
              </div>
            </motion.div>
            
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={staggerContainer}
              className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16"
            >
              {[
                {
                  name: "Базовый",
                  price: "20 000 ₽",
                  desktop: "10 постов/мес · 1 тон бренда · базовые шаблоны · ручной автопостинг · 1 правка/пост · без аналитики · 1 мес сопровождение · запуск 3–5 дней · поддержка 5 000 ₽/мес · ИИ-сервисы включено",
                  mobile: "10 постов в месяц · 1 тон бренда, базовые шаблоны · Ручной автопостинг, 1 правка на пост · Запуск за 3–5 дней · Поддержка: 5 000 ₽/мес",
                  featured: false,
                  tgText: "Добрый день. Меня заинтересовал тариф Базовый ContentBot. Свяжитесь со мной, пожалуйста."
                },
                {
                  name: "Стандартный",
                  price: "40 000 ₽",
                  desktop: "20 постов/мес · бренд‑тон · шаблоны под типы постов · автопостинг Telegram · 2 правки/пост · базовая аналитика · 1 мес сопровождение · запуск 5–7 дней · поддержка 7 000 ₽/мес · ИИ-сервисы включено",
                  mobile: "20 постов в месяц · Бренд‑тон, шаблоны под типы постов · Автопостинг в Telegram, 2 правки на пост · Базовая аналитика · Запуск за 5–7 дней · Поддержка: 7 000 ₽/мес",
                  featured: true,
                  tgText: "Добрый день. Меня заинтересовал тариф Стандартный ContentBot. Свяжитесь со мной, пожалуйста."
                },
                {
                  name: "Под ключ",
                  price: "60 000 ₽",
                  desktop: "30+ постов/мес · полная настройка тона · индивидуальные шаблоны · автопостинг Telegram + VK/Instagram · 3 правки/пост · полная аналитика · 1 мес + обучение · запуск 7–10 дней · поддержка 10 000 ₽/мес · ИИ-сервисы включено",
                  mobile: "30+ постов в месяц · Полная настройка тона, индивидуальные шаблоны · Автопостинг Telegram + VK/Instagram, 3 правки на пост · Полная аналитика, обучение · Запуск за 7–10 дней · Поддержка: 10 000 ₽/мес",
                  featured: false,
                  tgText: "Добрый день. Меня заинтересовал тариф Под ключ ContentBot. Свяжитесь со мной, пожалуйста."
                }
              ].map((plan, i) => (
                <motion.div 
                  key={i} 
                  variants={fadeUp} 
                  className={`p-6 md:p-8 rounded-2xl border shadow-sm flex flex-col relative ${
                    plan.featured 
                      ? "bg-primary text-primary-foreground border-primary shadow-primary/20 shadow-xl md:-translate-y-2" 
                      : "bg-card border-border hover:border-primary/30"
                  } transition-all duration-300`}
                >
                  {plan.featured && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-foreground text-background text-xs font-bold uppercase tracking-wider rounded-full">
                      Популярный
                    </span>
                  )}
                  
                  <div className="mb-6">
                    <h3 className={`text-xl font-bold mb-2 ${plan.featured ? "text-primary-foreground/90" : "text-muted-foreground"}`}>{plan.name}</h3>
                    <div className="text-3xl font-extrabold tracking-tight">{plan.price}</div>
                  </div>
                  
                  <ul className="hidden md:flex flex-col gap-3 text-sm mb-8 flex-1">
                    {plan.desktop.split('·').map((item, j) => (
                      <li key={j} className="flex items-start gap-2">
                        <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${plan.featured ? "text-primary-foreground/70" : "text-primary"}`} />
                        <span className={plan.featured ? "text-primary-foreground/90" : "text-card-foreground"}>{item.trim()}</span>
                      </li>
                    ))}
                  </ul>
                  
                  <ul className="flex md:hidden flex-col gap-3 text-sm mb-8 flex-1">
                    {plan.mobile.split('·').map((item, j) => (
                      <li key={j} className="flex items-start gap-2">
                        <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${plan.featured ? "text-primary-foreground/70" : "text-primary"}`} />
                        <span className={plan.featured ? "text-primary-foreground/90" : "text-card-foreground"}>{item.trim()}</span>
                      </li>
                    ))}
                  </ul>

                  <Button asChild variant={plan.featured ? "secondary" : "outline"} className="w-full mt-auto">
                    <a href={plan.tgText ? `${TELEGRAM_URL}?text=${encodeURIComponent(plan.tgText)}` : TELEGRAM_URL} target="_blank" rel="noopener noreferrer">
                      Выбрать тариф
                    </a>
                  </Button>
                </motion.div>
              ))}
            </motion.div>

            <motion.div variants={fadeUp} className="text-center">
              <Button size="lg" className="rounded-full" onClick={() => setConsultantOpen(true)}>
                Включить AI консультанта <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </motion.div>
          </div>
        </section>

        {/* 7. FAQ */}
        <section className="py-24 bg-muted/30 border-t border-border/50 px-4 sm:px-6">
          <div className="max-w-3xl mx-auto">
            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="text-center mb-12"
            >
              <h2 className="text-3xl md:text-4xl font-bold text-foreground">Вопросы и контакты</h2>
            </motion.div>

            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="mb-16 bg-card border border-border rounded-2xl p-2 md:p-4 shadow-sm"
            >
              <Accordion type="single" collapsible className="w-full">
                {[
                  {
                    q: "Нужно ли мне устанавливать отдельное приложение?",
                    a: "Нет. Бот работает внутри Telegram. Вы общаетесь с ним как с обычным собеседником."
                  },
                  {
                    q: "Я не умею писать лонгриды. Что тогда?",
                    a: "Достаточно тезисов, голосовых заметок или структуры. Бот поможет превратить это в посты."
                  },
                  {
                    q: "Можно ли попробовать бота перед оплатой тарифа?",
                    a: <>Да. <a href={TELEGRAM_URL} className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">Напишите в Telegram</a> — обсудим тестовый запуск и формат, который подойдёт именно вам.</>  
                  },
                  {
                    q: "Как происходит оплата?",
                    a: "Оплата по договору или счёту, в зависимости от вашего статуса (ИП, самозанятый, компания)."
                  },
                  {
                    q: "Что если мне не понравится результат?",
                    a: "В течение первого месяца мы вместе донастроим бота под ваш стиль и задачи, чтобы контент работал на вас."
                  }
                ].map((faq, i) => (
                  <AccordionItem key={i} value={`item-${i}`} className="px-4 border-b-border last:border-0">
                    <AccordionTrigger className="text-base md:text-lg font-semibold hover:no-underline">
                      {faq.q}
                    </AccordionTrigger>
                    <AccordionContent className="text-base">
                      {faq.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </motion.div>

            <motion.div 
              initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-100px" }}
              variants={fadeUp}
              className="bg-primary/5 border border-primary/20 rounded-2xl p-6 md:p-8 text-center"
            >
              <h3 className="text-xl font-bold text-foreground mb-4">Андрей Морозов — создатель ContentBot</h3>
              <p className="text-muted-foreground mb-6">
                Telegram: <a href={TELEGRAM_URL} className="text-primary hover:underline">@andrew7812</a>
              </p>
              <p className="text-foreground font-medium">
                Если у вас остались вопросы или вы хотите подобрать тариф под свои задачи — <a href={TELEGRAM_URL} className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">напишите в Telegram</a>, помогу выбрать.
              </p>
            </motion.div>
          </div>
        </section>

      </main>

      {/* 8. Footer */}
      <footer className="py-12 border-t border-border bg-background">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col items-center justify-center gap-6 text-center">
          <Button variant="outline" className="rounded-full bg-background" onClick={() => setConsultantOpen(true)}>
            Включить AI консультанта <ArrowRight className="ml-2 w-4 h-4" />
          </Button>
          <p className="text-sm text-muted-foreground">
            © ContentBot 2026
          </p>
        </div>
      </footer>
    </div>
  );
}
