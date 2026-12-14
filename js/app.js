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
    structure: null,
    fipiDemo: null,
    kompegeOpen: null,
    fipiYear: null,
    fipiVariantId: null,
    currentOpenId: null,
    currentFipiTaskKey: null,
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
    const [planRes, openRes, structRes, fipiRes, kompRes] = await Promise.all([
      fetch("data/thematic-plan.json"),
      fetch("data/open-training.json"),
      fetch("data/ege-structure.json"),
      fetch("data/fipi-demo.json"),
      fetch("data/kompege-open.json"),
    ]);
    if (!planRes.ok || !openRes.ok || !structRes.ok) throw new Error("Не удалось загрузить тренировку/план");
    state.plan = await planRes.json();
    state.openTraining = await openRes.json();
    state.structure = await structRes.json();
    if (fipiRes.ok) state.fipiDemo = await fipiRes.json();
    if (kompRes.ok) state.kompegeOpen = await kompRes.json();
    initFipiControls();
    renderFipiNumbers();
    renderFipiList();
    $("#stat-open").textContent = String(state.openTraining.count || state.openTraining.tasks.length);
    $("#stat-topics").textContent = String(state.plan.stats?.topics || state.plan.topics.length);
    fillSectionSelects();
    fillOpenEgeFilters();
    fillStructGroupSelect();
    renderStructure();
    renderOpenList();
    renderPlanList();
    fillAiTopics();
    initAiSettingsForm();
    seedAiChat();
  }

  function fipiVariantOptions() {
    const opts = [];
    (state.fipiDemo?.years || []).forEach((y) => {
      opts.push({
        id: `demo-${y.year}`,
        year: String(y.year),
        title: `Демоверсия ФИПИ ${y.year}`,
        kind: "demo",
        sourceUrl: "https://fipi.ru/ege/demoversii-specifikacii-kodifikatory",
        tasks: (y.tasks || []).map((t) => ({
          key: t.id,
          number: t.number,
          title: t.title,
          theme: t.theme,
          text: t.text,
          answer: t.answer,
          files: (t.files || []).map((name) => ({
            label: name,
            href: `data/fipi-files/${y.year}/${name}`,
          })),
          note: t.note,
          sourceLabel: `ФИПИ демо ${y.year}`,
        })),
      });
    });
    (state.kompegeOpen?.variants || []).forEach((v) => {
      opts.push({
        id: v.id,
        year: v.year,
        title: v.title,
        kind: "open",
        sourceUrl: v.sourceUrl,
        description: v.description,
        group: v.group,
        tasks: (v.tasks || []).map((t) => ({
          key: `${v.id}-${t.number}`,
          number: t.number,
          title: `№ ${t.number}`,
          theme: v.title,
          text: t.text,
          answer: t.answer,
          files: [],
          note: "Рисунки: [рисунок]. Полный вариант: " + (v.sourceUrl || "kompege.ru"),
          sourceLabel: `${v.year} · ${v.title}`,
          sourceUrl: v.sourceUrl,
        })),
      });
    });
    return opts;
  }

  function currentFipiVariant() {
    const opts = fipiVariantOptions();
    return opts.find((o) => o.id === state.fipiVariantId) || opts[0];
  }

  function initFipiControls() {
    const yearSel = $("#fipi-year");
    const varSel = $("#fipi-variant");
    if (!yearSel || !varSel) return;
    const opts = fipiVariantOptions();
    const years = [...new Set(opts.map((o) => o.year))];
    yearSel.innerHTML = years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");
    state.fipiYear = state.fipiYear || years[0];
    yearSel.value = state.fipiYear;
    fillFipiVariantSelect();
    const attr = $("#fipi-attr");
    if (attr) {
      const n = state.kompegeOpen?.count || 0;
      attr.textContent = `Открытых/реальных вариантов: ${n}. Плюс официальные демо ФИПИ. Источник архива: kompege.ru/archive.`;
    }
  }

  function fillFipiVariantSelect() {
    const varSel = $("#fipi-variant");
    if (!varSel) return;
    const opts = fipiVariantOptions().filter((o) => o.year === state.fipiYear || String(o.year) === String(state.fipiYear));
    varSel.innerHTML = opts
      .map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.title)} (${o.tasks.length})</option>`)
      .join("");
    if (!opts.find((o) => o.id === state.fipiVariantId)) {
      state.fipiVariantId = opts[0]?.id || null;
    }
    if (state.fipiVariantId) varSel.value = state.fipiVariantId;
  }

  function renderFipiNumbers() {
    const box = $("#fipi-numbers");
    const variant = currentFipiVariant();
    if (!box || !variant) return;
    box.innerHTML = "";
    const byNum = Object.fromEntries((variant.tasks || []).map((t) => [t.number, t]));
    for (let n = 1; n <= 27; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pick-num";
      btn.textContent = n;
      btn.disabled = !byNum[n];
      btn.title = byNum[n]?.title || `Задание ${n}`;
      btn.addEventListener("click", () => {
        if (byNum[n]) showFipiTask(byNum[n].key);
      });
      box.appendChild(btn);
    }
    const link = $("#fipi-source-link");
    if (link && variant.sourceUrl) link.href = variant.sourceUrl;
  }

  function renderFipiList() {
    const list = $("#fipi-list");
    const variant = currentFipiVariant();
    if (!list || !variant) return;
    list.innerHTML = "";
    (variant.tasks || []).forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `side-item${state.currentFipiTaskKey === t.key ? " active" : ""}`;
      btn.innerHTML = `
        <span class="t">${escapeHtml(t.title)}</span>
        <span class="s">${escapeHtml(t.theme || "")}${t.answer ? " · эталон" : ""}</span>
      `;
      btn.addEventListener("click", () => showFipiTask(t.key));
      list.appendChild(btn);
    });
  }

  function showFipiTask(key) {
    const variant = currentFipiVariant();
    const task = variant?.tasks.find((t) => t.key === key);
    if (!task) return;
    state.currentFipiTaskKey = key;
    renderFipiList();
    $$("#fipi-numbers .pick-num").forEach((b) => {
      b.classList.toggle("active", Number(b.textContent) === task.number);
    });

    $("#fipi-empty").hidden = true;
    $("#fipi-content").hidden = false;
    $("#fipi-heading").textContent = `${variant.title} · ${task.title}`;
    $("#fipi-text").textContent = task.text;
    $("#fipi-note").textContent = task.note || "";
    $("#fipi-answer").value = "";
    const fb = $("#fipi-feedback");
    fb.classList.remove("show", "feedback-ok", "feedback-bad");
    fb.textContent = "";

    const badges = $("#fipi-badges");
    badges.innerHTML = "";
    [
      { text: task.sourceLabel || "ФИПИ", cls: "orange" },
      { text: `ЕГЭ № ${task.number}`, cls: "green" },
      { text: variant.kind === "demo" ? "демо ФИПИ" : "открытый / реальный", cls: "" },
    ].forEach((b) => {
      const span = document.createElement("span");
      span.className = `badge ${b.cls}`.trim();
      span.textContent = b.text;
      badges.appendChild(span);
    });

    const files = $("#fipi-files");
    files.innerHTML = "";
    (task.files || []).forEach((f) => {
      const a = document.createElement("a");
      a.className = "btn btn-soft";
      a.href = f.href;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = `Файл: ${f.label}`;
      files.appendChild(a);
    });
    if (task.sourceUrl || variant.sourceUrl) {
      const a = document.createElement("a");
      a.className = "btn btn-soft";
      a.href = task.sourceUrl || variant.sourceUrl;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "Открыть на kompege / источнике";
      files.appendChild(a);
    }
  }

  function currentFipiTask() {
    const variant = currentFipiVariant();
    return variant?.tasks.find((t) => t.key === state.currentFipiTaskKey);
  }

  function checkFipiAnswer() {
    const task = currentFipiTask();
    if (!task) return;
    const fb = $("#fipi-feedback");
    if (!task.answer) {
      fb.textContent = "Эталон недоступен в выгрузке — откройте источник.";
      fb.classList.add("show");
      return;
    }
    const result = AITutor.checkAnswer($("#fipi-answer").value, String(task.answer), { type: "normalize" });
    const u = AITutor.normalize($("#fipi-answer").value).replace(/\s+/g, " ");
    const e = AITutor.normalize(String(task.answer)).replace(/\s+/g, " ");
    const ok = result.ok || u.replace(/ /g, "") === e.replace(/ /g, "");
    fb.textContent = ok ? "Верно." : `Пока неверно. Эталон: ${task.answer}`;
    fb.classList.add("show");
    fb.classList.toggle("feedback-ok", ok);
    fb.classList.toggle("feedback-bad", !ok);
  }

  function showFipiOfficialAnswer() {
    const task = currentFipiTask();
    if (!task) return;
    const fb = $("#fipi-feedback");
    fb.textContent = task.answer ? `Эталон: ${task.answer}` : "Эталон смотрите в источнике.";
    fb.classList.add("show");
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

  function countOpenForNumber(num) {
    return (state.openTraining?.tasks || []).filter((t) => (t.ege || []).includes(num)).length;
  }

  function fillStructGroupSelect() {
    const el = $("#struct-group");
    if (!el || !state.structure) return;
    el.innerHTML =
      `<option value="all">Все блоки</option>` +
      (state.structure.groups || [])
        .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.title)}</option>`)
        .join("");
  }

  function fillOpenEgeFilters() {
    const egeSel = $("#open-ege");
    if (!egeSel || !state.structure) return;
    egeSel.innerHTML =
      `<option value="all">Все номера ЕГЭ</option>` +
      state.structure.numbers
        .map((n) => `<option value="${n.number}">№ ${n.number}. ${escapeHtml(n.title)}</option>`)
        .join("");
    refreshSubtypeFilter();
  }

  function refreshSubtypeFilter() {
    const subSel = $("#open-subtype");
    if (!subSel || !state.structure) return;
    const ege = $("#open-ege")?.value || "all";
    let subtypes = [];
    if (ege === "all") {
      state.structure.numbers.forEach((n) => subtypes.push(...(n.subtypes || [])));
    } else {
      const rec = state.structure.numbers.find((n) => String(n.number) === String(ege));
      subtypes = rec?.subtypes || [];
    }
    const cur = subSel.value;
    subSel.innerHTML =
      `<option value="all">Все подтипы</option>` +
      subtypes.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.title)}</option>`).join("");
    if ([...subSel.options].some((o) => o.value === cur)) subSel.value = cur;
  }

  function renderStructure() {
    const box = $("#struct-groups");
    if (!box || !state.structure) return;
    const groupFilter = $("#struct-group")?.value || "all";
    const q = AITutor.normalize($("#struct-search")?.value || "");
    const groups = state.structure.groups || [];
    const byNum = Object.fromEntries(state.structure.numbers.map((n) => [n.number, n]));

    const visibleGroups = groups.filter((g) => groupFilter === "all" || g.id === groupFilter);
    box.innerHTML = visibleGroups
      .map((g) => {
        const cards = (g.numbers || [])
          .map((num) => byNum[num])
          .filter(Boolean)
          .filter((n) => {
            if (!q) return true;
            return (
              String(n.number).includes(q) ||
              AITutor.normalize(n.title).includes(q) ||
              (n.subtypes || []).some((s) => AITutor.normalize(s.title).includes(q))
            );
          });
        if (!cards.length) return "";
        return `
          <section class="struct-block">
            <h3>${escapeHtml(g.title)}</h3>
            <div class="struct-grid">
              ${cards
                .map((n) => {
                  const cnt = countOpenForNumber(n.number);
                  return `
                  <div class="struct-card" data-open-ege="${n.number}">
                    <div class="sn">${n.number}</div>
                    <div class="st">${escapeHtml(n.title)}</div>
                    <div class="sm">${escapeHtml(n.level || "")} · открытых: ${cnt}${n.needsSoft ? " · ПО" : ""}</div>
                    <div class="subtype-row">
                      ${(n.subtypes || [])
                        .map(
                          (s) =>
                            `<button type="button" class="subtype-chip" data-open-ege="${n.number}" data-open-subtype="${escapeHtml(s.id)}">${escapeHtml(s.title)}</button>`
                        )
                        .join("")}
                    </div>
                  </div>`;
                })
                .join("")}
            </div>
          </section>`;
      })
      .join("");
    if (!box.innerHTML.trim()) box.innerHTML = `<div class="empty">Ничего не найдено</div>`;
  }

  function openFromStructure(ege, subtype = "all") {
    $("#open-ege").value = String(ege);
    refreshSubtypeFilter();
    if (subtype && subtype !== "all") $("#open-subtype").value = subtype;
    else $("#open-subtype").value = "all";
    $("#open-search").value = "";
    switchTrainTab("tasks");
    renderOpenList();
    const first = filteredOpenTasks()[0];
    if (first) showOpenTask(first.id);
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
    const ege = $("#open-ege")?.value || "all";
    const subtype = $("#open-subtype")?.value || "all";
    return (state.openTraining?.tasks || []).filter((t) => {
      if (section !== "all" && t.section !== section) return false;
      if (grade !== "all" && String(t.grade) !== grade) return false;
      if (ege !== "all" && !(t.ege || []).map(String).includes(String(ege))) return false;
      if (subtype !== "all" && t.subtype !== subtype) return false;
      if (!q) return true;
      return (
        AITutor.normalize(t.title).includes(q) ||
        AITutor.normalize(t.text).includes(q) ||
        AITutor.normalize(t.topicTitle || "").includes(q) ||
        AITutor.normalize(t.egeTitle || "").includes(q)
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
        <span class="s">ЕГЭ ${(t.ege || []).join(", ")} · ${escapeHtml(t.subtype || "")} · ${t.grade} кл.</span>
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
      { text: "Открытый банк 947", cls: "orange" },
      { text: `${task.grade} класс`, cls: "" },
      { text: task.level || "", cls: "" },
      { text: task.section, cls: "" },
      ...(task.ege || []).map((n) => ({ text: `ЕГЭ ${n}`, cls: "green" })),
      ...(task.subtype ? [{ text: task.subtype, cls: "" }] : []),
    ].filter((b) => b.text).forEach((b) => {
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
        renderStructure();
        renderOpenList();
        renderPlanList();
      }
      if (name === "fipi") {
        renderFipiNumbers();
        renderFipiList();
      }
      setView(name);
    });

    document.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-train-tab]");
      if (tab) {
        switchTrainTab(tab.dataset.trainTab);
        return;
      }

      const chip = e.target.closest("[data-open-subtype]");
      if (chip && chip.hasAttribute("data-open-ege")) {
        e.stopPropagation();
        openFromStructure(chip.getAttribute("data-open-ege"), chip.getAttribute("data-open-subtype"));
        return;
      }
      const card = e.target.closest("[data-open-ege]");
      if (card && !e.target.closest("[data-open-subtype]")) {
        openFromStructure(card.getAttribute("data-open-ege"), "all");
        return;
      }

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
    $("#open-ege")?.addEventListener("change", () => {
      refreshSubtypeFilter();
      renderOpenList();
    });
    $("#open-subtype")?.addEventListener("change", renderOpenList);
    $("#struct-group")?.addEventListener("change", renderStructure);
    $("#struct-search")?.addEventListener("input", renderStructure);

    $("#fipi-year")?.addEventListener("change", () => {
      state.fipiYear = $("#fipi-year").value;
      state.fipiVariantId = null;
      state.currentFipiTaskKey = null;
      $("#fipi-content").hidden = true;
      $("#fipi-empty").hidden = false;
      fillFipiVariantSelect();
      renderFipiNumbers();
      renderFipiList();
    });
    $("#fipi-variant")?.addEventListener("change", () => {
      state.fipiVariantId = $("#fipi-variant").value;
      state.currentFipiTaskKey = null;
      $("#fipi-content").hidden = true;
      $("#fipi-empty").hidden = false;
      renderFipiNumbers();
      renderFipiList();
    });
    $("#btn-check-fipi")?.addEventListener("click", checkFipiAnswer);
    $("#btn-show-fipi-answer")?.addEventListener("click", showFipiOfficialAnswer);
    $("#fipi-answer")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") checkFipiAnswer();
    });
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
