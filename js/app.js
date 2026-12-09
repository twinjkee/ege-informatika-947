(() => {
  const state = {
    catalog: null,
    cache: new Map(),
    view: "home",
    currentNumber: null,
    currentTaskId: null,
    builder: new Map(), // number -> taskId | "random"
    variant: [],
    plan: null,
    openTraining: null,
    currentOpenId: null,
    aiQuiz: [],
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const toastEl = $("#toast");
  let toastTimer = null;

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  function setView(name) {
    state.view = name;
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    $$("[data-nav]").forEach((el) => {
      const nav = el.getAttribute("data-nav");
      el.classList.toggle("active", nav === name || (name === "variant" && nav === "builder"));
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function loadCatalog() {
    const res = await fetch("data/catalog.json");
    if (!res.ok) throw new Error("Не удалось загрузить каталог");
    state.catalog = await res.json();
    $("#stat-total").textContent = state.catalog.total.toLocaleString("ru-RU");
    renderNumberGrids();
    renderBuilderNumbers();
  }

  async function loadTrainingData() {
    const [planRes, openRes] = await Promise.all([
      fetch("data/thematic-plan.json"),
      fetch("data/open-training.json"),
    ]);
    if (!planRes.ok || !openRes.ok) throw new Error("Не удалось загрузить тренировку/план");
    state.plan = await planRes.json();
    state.openTraining = await openRes.json();
    $("#stat-open").textContent = String(state.openTraining.count || state.openTraining.tasks.length);
    $("#stat-topics").textContent = String(state.plan.stats?.topics || state.plan.topics.length);
    fillSectionSelects();
    renderOpenList();
    renderPlanList();
    fillAiTopics();
    initAiSettingsForm();
    seedAiChat();
  }

  function uniqueSections(fromTopics = true) {
    const set = new Set();
    if (fromTopics && state.plan?.sections) state.plan.sections.forEach((s) => set.add(s));
    (state.openTraining?.tasks || []).forEach((t) => t.section && set.add(t.section));
    return [...set];
  }

  function fillSectionSelects() {
    const sections = uniqueSections();
    ["#open-section", "#ai-section", "#plan-section"].forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      const current = el.value;
      el.innerHTML = `<option value="all">Все разделы</option>` + sections.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
      el.value = [...el.options].some((o) => o.value === current) ? current : "all";
    });
  }

  async function loadNumber(num) {
    if (state.cache.has(num)) return state.cache.get(num);
    const res = await fetch(`data/task-${num}.json`);
    if (!res.ok) throw new Error(`Нет данных для задания ${num}`);
    const data = await res.json();
    state.cache.set(num, data);
    return data;
  }

  function renderNumberCards(target, items, { clickable = true } = {}) {
    target.innerHTML = "";
    items.forEach((item, idx) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `number-card${item.available ? "" : " disabled"}`;
      card.style.animationDelay = `${Math.min(idx * 0.02, 0.4)}s`;
      card.innerHTML = `
        <div class="accent"></div>
        <div class="num">${item.number}</div>
        <div class="theme">${escapeHtml(item.theme)}</div>
        <div class="meta">${item.available ? `${item.count} заданий` : "пока нет файлов"}</div>
      `;
      if (clickable && item.available) {
        card.addEventListener("click", () => openNumber(item.number));
      }
      target.appendChild(card);
    });
  }

  function renderNumberGrids() {
    const nums = state.catalog.numbers;
    renderNumberCards($("#home-numbers"), nums);
    renderNumberCards($("#bank-numbers"), nums);
  }

  function escapeHtml(str = "") {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function openNumber(num) {
    setView("bank");
    $("#bank-overview").hidden = true;
    $("#bank-detail").hidden = false;
    $("#bank-crumb").textContent = `/ № ${num}`;
    state.currentNumber = num;
    state.currentTaskId = null;

    const data = await loadNumber(num);
    $("#detail-title").textContent = `Задание ${num}`;
    $("#detail-theme").textContent = data.theme || "";
    $("#theory-text").textContent = data.theory || "Краткой теории в файле нет.";
    $("#task-filter").value = "";
    $("#kind-filter").value = "all";
    $("#task-content").hidden = true;
    $("#task-empty").hidden = false;

    renderTaskList(data);
  }

  function filteredTasks(data) {
    const q = ($("#task-filter").value || "").trim().toLowerCase();
    const kind = $("#kind-filter").value;
    return data.tasks.filter((t) => {
      if (kind !== "all" && t.kind !== kind) return false;
      if (!q) return true;
      return (
        (t.title || "").toLowerCase().includes(q) ||
        (t.text || "").toLowerCase().includes(q) ||
        (t.code || "").toLowerCase().includes(q)
      );
    });
  }

  function renderTaskList(data) {
    const list = $("#task-list");
    const tasks = filteredTasks(data);
    list.innerHTML = "";
    if (!tasks.length) {
      list.innerHTML = `<div class="empty">Ничего не найдено</div>`;
      return;
    }
    tasks.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `side-item${state.currentTaskId === t.id ? " active" : ""}`;
      btn.innerHTML = `
        <span class="t">${escapeHtml(t.title)}</span>
        <span class="s">${t.kind === "example" ? "с ответом" : "тренировка"} · ${escapeHtml(t.source)}</span>
      `;
      btn.addEventListener("click", () => showTask(data, t.id));
      list.appendChild(btn);
    });
  }

  function showTask(data, taskId) {
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task) return;
    state.currentTaskId = taskId;
    renderTaskList(data);

    $("#task-empty").hidden = true;
    $("#task-content").hidden = false;
    $("#task-heading").textContent = `№ ${data.number} · ${task.title}`;
    $("#task-text").textContent = task.text;
    $("#answer-box").classList.remove("show");
    $("#answer-box").textContent = "";

    const badges = $("#task-badges");
    badges.innerHTML = "";
    const bits = [
      { text: `Задание ${data.number}`, cls: "" },
      { text: task.kind === "example" ? "С ответом" : "Тренировка", cls: task.kind === "example" ? "green" : "orange" },
      { text: task.source, cls: "" },
    ];
    bits.forEach((b) => {
      const span = document.createElement("span");
      span.className = `badge ${b.cls}`.trim();
      span.textContent = b.text;
      badges.appendChild(span);
    });

    const ansBtn = $("#btn-show-answer");
    if (task.answer) {
      ansBtn.hidden = false;
      ansBtn.onclick = () => {
        $("#answer-box").textContent = `Ответ: ${task.answer}`;
        $("#answer-box").classList.add("show");
      };
    } else {
      ansBtn.hidden = true;
    }

    $("#btn-add-variant").onclick = () => {
      state.builder.set(data.number, task.id);
      renderSlots();
      toast(`Задание ${data.number} добавлено в вариант`);
    };
  }

  function renderBuilderNumbers() {
    const box = $("#builder-numbers");
    box.innerHTML = "";
    state.catalog.numbers.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pick-num${state.builder.has(item.number) ? " active" : ""}`;
      btn.textContent = item.number;
      btn.disabled = !item.available;
      btn.title = item.theme;
      btn.addEventListener("click", () => {
        if (state.builder.has(item.number)) state.builder.delete(item.number);
        else state.builder.set(item.number, "random");
        renderBuilderNumbers();
        renderSlots();
      });
      box.appendChild(btn);
    });
  }

  async function renderSlots() {
    const box = $("#slot-list");
    const nums = [...state.builder.keys()].sort((a, b) => a - b);
    if (!nums.length) {
      box.innerHTML = `<div class="empty">Выберите номера слева</div>`;
      return;
    }

    box.innerHTML = "";
    for (const num of nums) {
      const data = await loadNumber(num);
      const selected = state.builder.get(num);
      const slot = document.createElement("div");
      slot.className = "slot";
      const options = [
        `<option value="random"${selected === "random" ? " selected" : ""}>Случайное</option>`,
        ...data.tasks.map(
          (t) =>
            `<option value="${escapeHtml(t.id)}"${selected === t.id ? " selected" : ""}>${escapeHtml(t.title)} (${t.kind === "example" ? "ответ" : "трен."})</option>`
        ),
      ].join("");
      slot.innerHTML = `
        <div class="n">${num}</div>
        <select class="select chip-input" data-num="${num}">${options}</select>
        <button class="remove" type="button" title="Убрать" data-remove="${num}">×</button>
      `;
      box.appendChild(slot);
    }

    $$("select[data-num]", box).forEach((sel) => {
      sel.addEventListener("change", () => {
        const num = Number(sel.dataset.num);
        state.builder.set(num, sel.value);
      });
    });
    $$("[data-remove]", box).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.builder.delete(Number(btn.dataset.remove));
        renderBuilderNumbers();
        renderSlots();
      });
    });
  }

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  async function buildVariant() {
    const nums = [...state.builder.keys()].sort((a, b) => a - b);
    if (!nums.length) {
      toast("Сначала выберите номера заданий");
      return;
    }
    const items = [];
    for (const num of nums) {
      const data = await loadNumber(num);
      if (!data.tasks.length) continue;
      let choice = state.builder.get(num);
      let task;
      if (!choice || choice === "random") task = pickRandom(data.tasks);
      else task = data.tasks.find((t) => t.id === choice) || pickRandom(data.tasks);
      items.push({ number: num, theme: data.theme, task });
    }
    state.variant = items;
    renderVariant();
    setView("variant");
  }

  function renderVariant() {
    const sheet = $("#variant-sheet");
    $("#variant-meta").textContent = `${state.variant.length} заданий · Школа № 947 · ИТ-класс · ${new Date().toLocaleDateString("ru-RU")}`;
    sheet.innerHTML = state.variant
      .map(
        (item, idx) => `
      <article class="variant-item">
        <h3>${idx + 1}. Задание ${item.number}. ${escapeHtml(item.theme || "")}</h3>
        <div class="badges">
          <span class="badge">${escapeHtml(item.task.title)}</span>
          <span class="badge ${item.task.kind === "example" ? "green" : "orange"}">${item.task.kind === "example" ? "с ответом" : "тренировка"}</span>
        </div>
        <div class="task-text">${escapeHtml(item.task.text)}</div>
        ${item.task.answer ? `<div class="answer-box show" style="margin-top:0.8rem">Ответ: ${escapeHtml(item.task.answer)}</div>` : ""}
      </article>`
      )
      .join("");
  }

  function filteredOpenTasks() {
    const q = AITutor.normalize($("#open-search")?.value || "");
    const section = $("#open-section")?.value || "all";
    const grade = $("#open-grade")?.value || "all";
    return (state.openTraining?.tasks || []).filter((t) => {
      if (section !== "all" && t.section !== section) return false;
      if (grade !== "all" && String(t.grade) !== grade) return false;
      if (!q) return true;
      return (
        AITutor.normalize(t.title).includes(q) ||
        AITutor.normalize(t.text).includes(q) ||
        AITutor.normalize(t.topicTitle || "").includes(q)
      );
    });
  }

  function renderOpenList() {
    const list = $("#open-list");
    if (!list) return;
    const tasks = filteredOpenTasks();
    list.innerHTML = "";
    if (!tasks.length) {
      list.innerHTML = `<div class="empty">Нет заданий по фильтру</div>`;
      return;
    }
    tasks.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `side-item${state.currentOpenId === t.id ? " active" : ""}`;
      btn.innerHTML = `
        <span class="t">${escapeHtml(t.title)}</span>
        <span class="s">${t.grade} кл. · ЕГЭ ${(t.ege || []).join(", ") || "—"} · ${escapeHtml(t.section)}</span>
      `;
      btn.addEventListener("click", () => showOpenTask(t.id));
      list.appendChild(btn);
    });
  }

  function showOpenTask(id) {
    const task = state.openTraining.tasks.find((t) => t.id === id);
    if (!task) return;
    state.currentOpenId = id;
    renderOpenList();
    $("#open-empty").hidden = true;
    $("#open-content").hidden = false;
    $("#open-heading").textContent = task.title;
    $("#open-text").textContent = task.text;
    $("#open-answer").value = "";
    const fb = $("#open-feedback");
    fb.classList.remove("show", "feedback-ok", "feedback-bad");
    fb.textContent = "";
    $("#open-ai-box").hidden = true;

    const badges = $("#open-badges");
    badges.innerHTML = "";
    [
      { text: "Открытый источник", cls: "orange" },
      { text: `${task.grade} класс`, cls: "" },
      { text: task.section, cls: "" },
      ...(task.ege || []).map((n) => ({ text: `ЕГЭ ${n}`, cls: "green" })),
    ].forEach((b) => {
      const span = document.createElement("span");
      span.className = `badge ${b.cls}`.trim();
      span.textContent = b.text;
      badges.appendChild(span);
    });
  }

  function checkOpenAnswer() {
    const task = state.openTraining.tasks.find((t) => t.id === state.currentOpenId);
    if (!task) return;
    const result = AITutor.checkAnswer($("#open-answer").value, task.answer, task.check);
    const fb = $("#open-feedback");
    fb.textContent = result.message;
    fb.classList.add("show");
    fb.classList.toggle("feedback-ok", result.ok);
    fb.classList.toggle("feedback-bad", !result.ok);
    if (result.ok) {
      $("#open-ai-box").hidden = false;
      $("#open-ai-box").innerHTML = `<h3>ИИ рекомендует закрепить</h3><pre style="white-space:pre-wrap;margin:0;font:inherit">${escapeHtml(
        AITutor.reinforceFromTask(state.plan, task)
      )}</pre>`;
    }
  }

  function showOpenHint() {
    const task = state.openTraining.tasks.find((t) => t.id === state.currentOpenId);
    if (!task) return;
    const hints = task.hints || [];
    const fb = $("#open-feedback");
    fb.textContent = hints.length ? `Подсказка: ${hints[0]}` : "Подсказок нет — спросите ИИ-наставника.";
    fb.classList.add("show");
  }

  async function reinforceOpenWithAI() {
    const task = state.openTraining.tasks.find((t) => t.id === state.currentOpenId);
    if (!task) return;
    switchTrainTab("ai");
    if (task.topicHint) {
      const topic = AITutor.topicById(state.plan, task.topicHint);
      if (topic) {
        $("#ai-grade").value = String(topic.grade);
        $("#ai-section").value = topic.section;
        fillAiTopics();
        $("#ai-topic").value = topic.id;
      }
    }
    const text = AITutor.reinforceFromTask(state.plan, task);
    $("#ai-workspace").innerHTML = `<h3>Закрепление после открытого задания</h3><pre style="white-space:pre-wrap;margin:0;font:inherit">${escapeHtml(text)}</pre>`;
    appendAiChat("user", `Закрепи задание: ${task.title}`);
    const reply = await AITutor.ask(state.plan, `Как закрепить тему после задания «${task.title}»?`, {
      task,
      topic: AITutor.topicById(state.plan, task.topicHint),
    });
    appendAiChat("bot", reply.text);
    startAiQuiz();
  }

  function switchTrainTab(name) {
    $$(".train-tab").forEach((t) => t.classList.toggle("active", t.dataset.trainTab === name));
    $$(".train-panel").forEach((p) => p.classList.toggle("active", p.id === `train-panel-${name}`));
  }

  function renderPlanList() {
    const box = $("#plan-list");
    if (!box || !state.plan) return;
    const topics = AITutor.filterTopics(state.plan, {
      grade: $("#plan-grade")?.value || "all",
      section: $("#plan-section")?.value || "all",
      q: $("#plan-search")?.value || "",
    });
    box.innerHTML = topics
      .slice(0, 80)
      .map(
        (t) => `
      <article class="plan-card">
        <div class="badges">
          <span class="badge">${t.grade} класс</span>
          <span class="badge orange">${escapeHtml(t.section)}</span>
          ${(t.ege || []).map((n) => `<span class="badge green">ЕГЭ ${n}</span>`).join("")}
        </div>
        <h3>${escapeHtml(t.title)}</h3>
        <p>${escapeHtml(t.text)}</p>
        <div class="task-actions">
          <button type="button" class="btn btn-soft" data-ai-topic="${escapeHtml(t.id)}">Закрепить с ИИ</button>
        </div>
      </article>`
      )
      .join("");
    if (!topics.length) box.innerHTML = `<div class="empty">Ничего не найдено</div>`;
  }

  function fillAiTopics() {
    const grade = $("#ai-grade")?.value || "all";
    const section = $("#ai-section")?.value || "all";
    const topics = AITutor.filterTopics(state.plan, { grade, section });
    const sel = $("#ai-topic");
    if (!sel) return;
    sel.innerHTML = topics
      .slice(0, 120)
      .map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title.slice(0, 90))}</option>`)
      .join("");
  }

  function currentAiTopic() {
    return AITutor.topicById(state.plan, $("#ai-topic")?.value);
  }

  function startAiQuiz() {
    const topic = currentAiTopic();
    if (!topic) {
      toast("Выберите тему плана");
      return;
    }
    state.aiQuiz = AITutor.buildQuiz(state.plan, topic, 3);
    $("#ai-workspace").innerHTML = `
      <h3>Мини-тест: ${escapeHtml(topic.title)}</h3>
      <p class="muted">Ответьте своими словами — ИИ проверит по тематическому плану.</p>
      ${state.aiQuiz
        .map(
          (q, i) => `
        <div class="quiz-item">
          <strong>${i + 1}. ${escapeHtml(q.prompt)}</strong>
          <input class="search" data-quiz="${i}" placeholder="Ваш ответ…" />
        </div>`
        )
        .join("")}
      <button type="button" class="btn btn-accent" id="btn-ai-quiz-check">Проверить мини-тест</button>
      <div id="ai-quiz-result" class="answer-box" style="margin-top:0.8rem"></div>
    `;
  }

  function checkAiQuiz() {
    let ok = 0;
    const notes = [];
    state.aiQuiz.forEach((q, i) => {
      const val = document.querySelector(`[data-quiz="${i}"]`)?.value || "";
      let res;
      if (q.kind === "soft" || q.kind === "ege") res = AITutor.scoreSoft(val, q);
      else res = AITutor.checkAnswer(val, q.answer);
      if (res.ok) ok += 1;
      notes.push(`${i + 1}) ${res.message}`);
    });
    const box = $("#ai-quiz-result");
    box.classList.add("show");
    box.classList.toggle("feedback-ok", ok === state.aiQuiz.length);
    box.classList.toggle("feedback-bad", ok < state.aiQuiz.length);
    box.innerHTML = `<strong>Результат: ${ok}/${state.aiQuiz.length}</strong><br>${notes.map(escapeHtml).join("<br>")}`;
  }

  function showAiCard() {
    const topic = currentAiTopic();
    if (!topic) return toast("Выберите тему");
    $("#ai-workspace").innerHTML = `
      <h3>Карточка темы</h3>
      <div class="badges">
        <span class="badge">${topic.grade} класс</span>
        <span class="badge orange">${escapeHtml(topic.section)}</span>
        ${(topic.ege || []).map((n) => `<span class="badge green">ЕГЭ ${n}</span>`).join("")}
      </div>
      <p><strong>${escapeHtml(topic.title)}</strong></p>
      <p>${escapeHtml(topic.text)}</p>
      <p class="muted">Повторите вслух определение, затем запустите мини-тест.</p>
    `;
  }

  function showAiPath() {
    const topic = currentAiTopic();
    if (!topic) return toast("Выберите тему");
    $("#ai-workspace").innerHTML = `<h3>Траектория ЕГЭ</h3><pre style="white-space:pre-wrap;margin:0;font:inherit">${escapeHtml(
      AITutor.egePath(topic)
    )}</pre>`;
  }

  function seedAiChat() {
    const chat = $("#ai-chat");
    if (!chat) return;
    chat.innerHTML = "";
    appendAiChat(
      "bot",
      "Привет! Я ИИ-наставник ИТ-класса школы № 947. Помогу закрепить темы тематического плана 10–11 и связать их с ЕГЭ."
    );
  }

  function appendAiChat(role, text) {
    const chat = $("#ai-chat");
    if (!chat) return;
    const div = document.createElement("div");
    div.className = `ai-msg ${role}`;
    div.textContent = text;
    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;
  }

  async function askAiChat() {
    const input = $("#ai-chat-input");
    const q = (input.value || "").trim();
    if (!q) return;
    input.value = "";
    appendAiChat("user", q);
    appendAiChat("bot", "Думаю по тематическому плану…");
    const reply = await AITutor.ask(state.plan, q, { topic: currentAiTopic() });
    const nodes = $$("#ai-chat .ai-msg.bot");
    const last = nodes[nodes.length - 1];
    if (last && last.textContent.includes("Думаю")) last.textContent = reply.text;
    else appendAiChat("bot", reply.text);
  }

  function initAiSettingsForm() {
    const s = AITutor.loadSettings();
    if ($("#ai-endpoint")) $("#ai-endpoint").value = s.endpoint || "";
    if ($("#ai-key")) $("#ai-key").value = s.key || "";
    if ($("#ai-model")) $("#ai-model").value = s.model || "gpt-4o-mini";
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      const nav = e.target.closest("[data-nav]");
      if (!nav) return;
      e.preventDefault();
      const name = nav.getAttribute("data-nav");
      if (name === "bank") {
        $("#bank-overview").hidden = false;
        $("#bank-detail").hidden = true;
        $("#bank-crumb").textContent = "";
      }
      if (name === "builder") renderSlots();
      if (name === "train") {
        renderOpenList();
        renderPlanList();
      }
      setView(name);
    });

    document.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-train-tab]");
      if (tab) switchTrainTab(tab.dataset.trainTab);

      const aiTopicBtn = e.target.closest("[data-ai-topic]");
      if (aiTopicBtn) {
        const id = aiTopicBtn.getAttribute("data-ai-topic");
        const topic = AITutor.topicById(state.plan, id);
        switchTrainTab("ai");
        if (topic) {
          $("#ai-grade").value = String(topic.grade);
          $("#ai-section").value = topic.section;
          fillAiTopics();
          $("#ai-topic").value = id;
          showAiCard();
          startAiQuiz();
        }
      }

      if (e.target.id === "btn-ai-quiz-check") checkAiQuiz();
    });

    $("#bank-search").addEventListener("input", () => {
      const q = $("#bank-search").value.trim().toLowerCase();
      const filtered = state.catalog.numbers.filter(
        (n) => !q || String(n.number).includes(q) || n.theme.toLowerCase().includes(q)
      );
      renderNumberCards($("#bank-numbers"), filtered);
    });

    $("#task-filter").addEventListener("input", async () => {
      if (!state.currentNumber) return;
      renderTaskList(await loadNumber(state.currentNumber));
    });
    $("#kind-filter").addEventListener("change", async () => {
      if (!state.currentNumber) return;
      renderTaskList(await loadNumber(state.currentNumber));
    });

    $("#btn-all-nums").addEventListener("click", () => {
      state.catalog.numbers.forEach((n) => {
        if (n.available) state.builder.set(n.number, "random");
      });
      renderBuilderNumbers();
      renderSlots();
    });
    $("#btn-clear-nums").addEventListener("click", () => {
      state.builder.clear();
      renderBuilderNumbers();
      renderSlots();
    });
    $("#btn-build").addEventListener("click", buildVariant);
    $("#btn-randomize").addEventListener("click", async () => {
      const available = state.catalog.numbers.filter((n) => n.available);
      const count = Math.min(10, available.length);
      const shuffled = [...available].sort(() => Math.random() - 0.5).slice(0, count);
      state.builder.clear();
      shuffled.forEach((n) => state.builder.set(n.number, "random"));
      renderBuilderNumbers();
      await renderSlots();
      toast(`Случайно выбрано ${count} номеров`);
    });
    $("#btn-print").addEventListener("click", () => window.print());
    $("#btn-back-builder").addEventListener("click", () => setView("builder"));

    $("#open-search")?.addEventListener("input", renderOpenList);
    $("#open-section")?.addEventListener("change", renderOpenList);
    $("#open-grade")?.addEventListener("change", renderOpenList);
    $("#btn-check-open")?.addEventListener("click", checkOpenAnswer);
    $("#btn-hint-open")?.addEventListener("click", showOpenHint);
    $("#btn-ai-reinforce")?.addEventListener("click", reinforceOpenWithAI);
    $("#open-answer")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") checkOpenAnswer();
    });

    $("#plan-search")?.addEventListener("input", renderPlanList);
    $("#plan-grade")?.addEventListener("change", renderPlanList);
    $("#plan-section")?.addEventListener("change", renderPlanList);

    $("#ai-grade")?.addEventListener("change", fillAiTopics);
    $("#ai-section")?.addEventListener("change", fillAiTopics);
    $("#btn-ai-quiz")?.addEventListener("click", startAiQuiz);
    $("#btn-ai-card")?.addEventListener("click", showAiCard);
    $("#btn-ai-path")?.addEventListener("click", showAiPath);
    $("#btn-ai-ask")?.addEventListener("click", askAiChat);
    $("#ai-chat-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") askAiChat();
    });
    $("#btn-ai-save")?.addEventListener("click", () => {
      AITutor.saveSettings({
        endpoint: $("#ai-endpoint").value.trim(),
        key: $("#ai-key").value.trim(),
        model: $("#ai-model").value.trim() || "gpt-4o-mini",
      });
      toast("Настройки ИИ сохранены в браузере");
    });
  }

  async function init() {
    bindEvents();
    try {
      await loadCatalog();
      await loadTrainingData();
    } catch (err) {
      console.error(err);
      toast("Ошибка загрузки данных. Откройте сайт через локальный сервер.");
    }
  }

  init();
})();
