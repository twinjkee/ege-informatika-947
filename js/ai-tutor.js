window.AITutor = (() => {
  const SETTINGS_KEY = "ege947-ai-settings";

  function loadSettings() {
    try {
      return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveSettings(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  }

  function normalize(s) {
    return String(s || "")
      .trim()
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[\s.]+$/g, "")
      .replace(/\s+/g, " ");
  }

  function checkAnswer(user, expected, check = { type: "exact" }) {
    const u = normalize(user);
    const e = normalize(expected);
    if (!u) return { ok: false, message: "Введите ответ." };
    if (check.type === "normalize" || check.type === "exact") {
      if (u === e) return { ok: true, message: "Верно! Материал закреплён." };
      if (u.replace(/\s/g, "") === e.replace(/\s/g, "")) {
        return { ok: true, message: "Верно!" };
      }
      return { ok: false, message: `Пока неверно. Эталон: ${expected}` };
    }
    return u === e
      ? { ok: true, message: "Верно!" }
      : { ok: false, message: `Пока неверно. Эталон: ${expected}` };
  }

  function topicById(plan, id) {
    return (plan.topics || []).find((t) => t.id === id);
  }

  function filterTopics(plan, { grade = "all", section = "all", q = "" } = {}) {
    const query = normalize(q);
    return (plan.topics || []).filter((t) => {
      if (grade !== "all" && String(t.grade) !== String(grade)) return false;
      if (section !== "all" && t.section !== section) return false;
      if (!query) return true;
      return (
        normalize(t.title).includes(query) ||
        normalize(t.text).includes(query) ||
        normalize(t.section).includes(query)
      );
    });
  }

  function cardsForTopic(plan, topicId) {
    return (plan.cards || []).filter((c) => c.topicId === topicId);
  }

  function buildQuiz(plan, topic, count = 3) {
    if (!topic) return [];
    const cards = cardsForTopic(plan, topic.id);
    const quiz = [];

    if (cards.length) {
      quiz.push({
        id: "q-recall",
        prompt: cards[0].prompt,
        answer: cards[0].answer,
        kind: "recall",
      });
    }

    quiz.push({
      id: "q-summary",
      prompt: `Назовите 1–2 ключевых понятия темы «${topic.title}».`,
      answer: topic.title,
      kind: "soft",
      accept: (topic.keywords || []).slice(0, 8),
    });

    if (topic.ege && topic.ege.length) {
      quiz.push({
        id: "q-ege",
        prompt: `Какие номера ЕГЭ полезно решать для темы «${topic.title}»? Укажите через запятую.`,
        answer: topic.ege.join(", "),
        kind: "ege",
        ege: topic.ege,
      });
    } else {
      quiz.push({
        id: "q-use",
        prompt: `Зачем нужна тема «${topic.title}» в курсе информатики ИТ-класса?`,
        answer: topic.text.slice(0, 180),
        kind: "soft",
      });
    }

    quiz.push({
      id: "q-detail",
      prompt: `Дополните мысль из плана: «${topic.text.slice(0, 110)}…». Что важно запомнить?`,
      answer: topic.text.slice(0, 220),
      kind: "soft",
    });

    return quiz.slice(0, count);
  }

  function scoreSoft(user, item) {
    const u = normalize(user);
    if (!u || u.length < 3) return { ok: false, message: "Ответ слишком короткий — сформулируйте полнее." };
    if (item.kind === "ege" && item.ege) {
      const nums = [...u.matchAll(/\d{1,2}/g)].map((m) => Number(m[0]));
      const hit = item.ege.filter((n) => nums.includes(n));
      if (hit.length) {
        return {
          ok: true,
          message: `Хорошо: вы указали ЕГЭ ${hit.join(", ")}. По плану полезны: ${item.ege.join(", ")}.`,
        };
      }
      return {
        ok: false,
        message: `Добавьте номера ЕГЭ. Рекомендуются: ${item.ege.join(", ")}.`,
      };
    }
    if (item.accept && item.accept.length) {
      const hit = item.accept.filter((k) => u.includes(normalize(k)));
      if (hit.length) {
        return { ok: true, message: `Отлично, ключевые слова: ${hit.slice(0, 3).join(", ")}.` };
      }
    }
    const a = normalize(item.answer);
    const overlap = a
      .split(/\W+/)
      .filter((w) => w.length > 4 && u.includes(w)).length;
    if (overlap >= 2 || (a && u.includes(a.slice(0, 20)))) {
      return { ok: true, message: "Похоже на верное понимание темы." };
    }
    return {
      ok: false,
      message: `Уточните формулировку. Опора из плана: ${item.answer.slice(0, 160)}…`,
    };
  }

  function reinforceFromTask(plan, task) {
    const topic = topicById(plan, task.topicHint);
    const ege = (task.ege || []).join(", ") || "—";
    const lines = [
      `ИИ-закрепление по заданию «${task.title}»`,
      "",
      `1) Тема плана: ${task.topicTitle || topic?.title || task.section}`,
      `2) Раздел: ${task.section} · ${task.grade} класс`,
      `3) Связь с ЕГЭ: ${ege}`,
      "",
      "Что закрепить:",
      `• ${task.aiFocus}`,
      topic ? `• Фрагмент плана: ${topic.text.slice(0, 220)}` : "",
      "",
      "Мини-шаги:",
      "• Повторите определение/правило своими словами",
      "• Решите ещё 1 похожее задание из банка ЕГЭ по указанным номерам",
      "• Объясните решение однокласснику или ИИ-наставнику",
    ].filter(Boolean);
    return lines.join("\n");
  }

  function localReply(plan, question, context = {}) {
    const q = normalize(question);
    const topics = plan.topics || [];
    let best = null;
    let score = 0;
    for (const t of topics) {
      let s = 0;
      const blob = normalize(`${t.title} ${t.text} ${t.section}`);
      for (const w of q.split(/\s+/)) {
        if (w.length < 4) continue;
        if (blob.includes(w)) s += 1;
      }
      if ((t.ege || []).some((n) => q.includes(String(n)))) s += 2;
      if (s > score) {
        score = s;
        best = t;
      }
    }

    if (/траектор|какие задания|номер|егэ/.test(q) && best) {
      return [
        `По тематическому плану ближе всего тема «${best.title}» (${best.grade} кл., ${best.section}).`,
        best.ege?.length
          ? `Для закрепления решайте ЕГЭ: ${best.ege.join(", ")}.`
          : "К этой теме прямых номеров ЕГЭ в карте пока мало — закрепите теорию карточками ИИ.",
        `Кратко из плана: ${best.text.slice(0, 240)}`,
      ].join("\n");
    }

    if (/фано|код/.test(q)) {
      return (
        "Условие Фано: ни одно кодовое слово не является началом другого. " +
        "Это тема кодирования из теоретических основ. Закрепляйте ЕГЭ №4, затем связку с информационным объёмом (№11)."
      );
    }

    if (/логик|истинн/.test(q)) {
      return (
        "Логика в плане: таблицы истинности, законы алгебры логики, СДНФ/СКНФ. " +
        "Закрепление: ЕГЭ №2 и №15. Сначала упростите выражение, затем переберите наборы."
      );
    }

    if (best && score > 0) {
      return [
        `Нашёл тему плана: «${best.title}».`,
        `${best.text.slice(0, 260)}`,
        best.ege?.length ? `Рекомендуемые номера ЕГЭ: ${best.ege.join(", ")}.` : "",
        "Могу запустить мини-тест закрепления по этой теме во вкладке «ИИ-закрепление».",
      ]
        .filter(Boolean)
        .join("\n");
    }

    if (context.task) {
      return reinforceFromTask(plan, context.task);
    }

    return (
      "Я наставник по тематическому плану информатики 10–11 (углублённый, 2026–2027) для ИТ-класса школы № 947. " +
      "Спросите про тему (например, «маска подсети», «рекурсия», «Фано») или откройте мини-тест закрепления."
    );
  }

  async function ask(plan, question, context = {}) {
    const settings = loadSettings();
    const local = localReply(plan, question, context);
    if (!settings.endpoint || !settings.key) return { source: "local", text: local };

    try {
      const messages = [
        {
          role: "system",
          content:
            "Ты ИИ-наставник ИТ-класса ГБОУ Школа № 947. Закрепляй материал строго по тематическому плану информатики углублённый 10–11 (2026–2027). " +
            "Отвечай кратко по-русски, давай шаги закрепления и связывай с номерами ЕГЭ 1–23.",
        },
        {
          role: "user",
          content: `Контекст плана: ${JSON.stringify(context.topic || {}).slice(0, 1200)}\nВопрос: ${question}`,
        },
      ];
      const res = await fetch(settings.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${settings.key}`,
        },
        body: JSON.stringify({
          model: settings.model || "gpt-4o-mini",
          messages,
          temperature: 0.3,
        }),
      });
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content || local;
      return { source: "api", text };
    } catch (err) {
      return {
        source: "local",
        text: `${local}\n\n(Внешний ИИ недоступен: ${err.message}. Использован встроенный наставник.)`,
      };
    }
  }

  function egePath(topic) {
    if (!topic) return "Выберите тему.";
    const ege = topic.ege || [];
    return [
      `Траектория закрепления: «${topic.title}»`,
      `Класс: ${topic.grade} · Раздел: ${topic.section}`,
      "",
      ege.length
        ? `Шаг 1. Теория плана\nШаг 2. Открытая тренировка по теме\nШаг 3. Банк ЕГЭ: ${ege.join(", ")}\nШаг 4. Мини-тест ИИ повторно через день`
        : `Шаг 1. Карточка темы\nШаг 2. Мини-тест ИИ\nШаг 3. Связанный раздел банка ЕГЭ по ключевым словам`,
      "",
      `Опора из плана: ${topic.text.slice(0, 280)}`,
    ].join("\n");
  }

  return {
    loadSettings,
    saveSettings,
    checkAnswer,
    filterTopics,
    topicById,
    buildQuiz,
    scoreSoft,
    reinforceFromTask,
    ask,
    egePath,
    normalize,
  };
})();
