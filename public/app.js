const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const sendButton = document.querySelector("#send-button");
const messagesElement = document.querySelector("#messages");
const newConversationButton = document.querySelector("#new-conversation-button");
const draftStatus = document.querySelector("#draft-status");
const transferButton = document.querySelector("#chat-to-proposal");
const transferStatus = document.querySelector("#chat-to-proposal-status");
const initialGreeting = messagesElement.firstElementChild.cloneNode(true);

const ERROR_MESSAGE = "Сейчас не удалось получить ответ. Пожалуйста, попробуйте ещё раз.";
const WAITING_MESSAGE = "Получаю ответ…";
const RETRYING_MESSAGE = "Связь нестабильна, повторяю запрос…";
const conversation = [];
let isSending = false;
let requestId = 0;
let activeController = null;

function startNewConversation({ focus = true, resetTools = true } = {}) {
  // Invalidate first: an aborted request must never affect the next dialogue.
  requestId += 1;
  activeController?.abort();
  activeController = null;
  conversation.length = 0;
  messagesElement.replaceChildren(initialGreeting.cloneNode(true));
  messagesElement.scrollTo({ top: 0, behavior: "instant" });
  input.value = "";
  if (draftStatus) draftStatus.textContent = "";
  if (transferStatus) transferStatus.hidden = true;
  if (resetTools) {
    resetEquipment?.();
    resetTco?.();
    supportMap?.reset();
  }
  resizeInput();
  setSending(false);
  if (focus) input.focus();
}

function scrollToLatest() {
  messagesElement.scrollTo({
    top: messagesElement.scrollHeight,
    behavior: "smooth",
  });
}

function visibleReply(text, summary) {
  const reply = text.replaceAll("**", "");
  if (!summary) return reply;
  const lines = reply.trimEnd().split(/\r?\n/);
  const summaryLines = summary.split("\n");
  const lastLines = lines.slice(-summaryLines.length).map((line) => line.trim()).join("\n");
  if (lastLines !== summary) return reply;
  return lines.slice(0, -summaryLines.length).join("\n").trimEnd();
}

function createMessage(role, text, options = {}) {
  const article = document.createElement("article");
  const isUser = role === "user";
  article.className = `message ${isUser ? "user-message" : "assistant-message"}`;

  if (options.error) {
    article.classList.add("error-message");
  }

  if (!isUser) {
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "SP";
    article.append(avatar);
  }

  const content = document.createElement("div");
  content.className = "message-content";

  const author = document.createElement("span");
  author.className = "message-author";
  author.textContent = isUser ? "Вы" : "AI-консультант";

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = isUser ? text : visibleReply(text, options.summary);

  content.append(author);
  if (bubble.textContent) content.append(bubble);
  if (!isUser && options.summary) content.append(createCopyActions(options.summary));
  article.append(content);
  messagesElement.append(article);
  scrollToLatest();

  return article;
}

function createCopyActions(text, {
  buttonLabel = "Скопировать резюме",
  fieldLabel = "Резюме для ручного копирования",
  successMessage = "Резюме в буфере обмена. Вставьте его в документ, письмо или заметки через Ctrl+V (⌘V на Mac).",
  fallbackMessage = "Резюме выделено. Скопируйте его из поля.",
  showText = false,
} = {}) {
  const actions = document.createElement("div");
  actions.className = "summary-actions";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "copy-summary-button";
  copy.textContent = buttonLabel;
  copy.title = `${buttonLabel}. Текст можно вставить в письмо или документ.`;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const manual = document.createElement("textarea");
  manual.setAttribute("aria-label", fieldLabel);
  manual.rows = 5;
  manual.readOnly = true;
  manual.value = text;
  manual.hidden = !showText;
  copy.addEventListener("click", async () => {
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(text);
      manual.hidden = !showText;
      status.textContent = successMessage;
    } catch {
      manual.hidden = false;
      manual.focus();
      manual.select();
      status.textContent = fallbackMessage;
    }
  });
  actions.append(copy, status, manual);
  return actions;
}

function prepareDraft(text, status, dialog) {
  const draft = [input.value.trim(), text].filter(Boolean).join("\n\n");
  if (isSending || draft.length > input.maxLength) {
    status.textContent = isSending
      ? "Дождитесь текущего ответа, затем добавьте данные в чат."
      : "В черновике не хватает места. Сократите его или скопируйте данные отдельно.";
    return;
  }
  dialog?.close();
  input.value = draft;
  draftStatus.textContent = "Черновик готов. Проверьте текст и отправьте сообщение, когда будете готовы.";
  globalThis.ServicePilotWorkspace?.show("consultation");
  resizeInput();
  input.focus();
}

function addDiscussionAction(actions, dialog, text) {
  const status = actions.querySelector("[role=status]");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "equipment-button discuss-button";
  button.textContent = "Обсудить с AI";
  button.addEventListener("click", () => prepareDraft(text, status, dialog));
  actions.insertBefore(button, status);
}

const NEEDS_CLARIFICATION = "Требует уточнения";

function readFields(container) {
  return Object.fromEntries(Array.from(container.elements)
    .filter((field) => field.name)
    .map((field) => [field.name, field.value.trim()]));
}

function formatEquipment({ group, manufacturer, model, quantity }) {
  const name = [manufacturer, model].filter(Boolean).join(" ");
  const description = [group, name].filter(Boolean).join(" · ") || "Оборудование";
  return `${description} — ${quantity ? `${quantity} шт.` : "количество требует уточнения"}${model ? "" : ", модель требует уточнения"}`;
}

function setupSupportMap(map) {
  const mapForm = map.querySelector("#map-form");
  const content = map.querySelector("#map-content");
  const heading = map.querySelector("#support-map-heading");
  const source = map.querySelector("#support-map-source");
  const calculationActions = map.querySelector("#map-calculation-actions");
  const calculationNext = map.querySelector("#map-calculation-next");
  const quickTools = map.querySelector("#map-quick-tools");
  const toggle = document.querySelector("#toggle-support-map");
  const catalog = globalThis.ServicePilotCatalog;
  let equipment = { items: [] };
  let comparison;

  function readConfirmed() {
    const data = readFields(mapForm);
    if (!mapForm.elements.users.validity.valid || !Number.isSafeInteger(Number(data.users))) data.users = "";
    return {
      ...data,
      customTerms: mapForm.elements.customTerms.checked,
      plan: catalog.packages.find(({ id }) => id === data.package),
    };
  }

  function section(title) {
    const element = document.createElement("section");
    element.className = "map-section";
    const heading = document.createElement("h3");
    heading.textContent = title;
    element.append(heading);
    return element;
  }

  function addParagraph(element, text, className = "") {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    paragraph.className = className;
    element.append(paragraph);
  }

  function addList(section, values) {
    const list = document.createElement("ul");
    for (const value of values) {
      const item = document.createElement("li");
      item.textContent = value;
      list.append(item);
    }
    section.append(list);
  }

  function renderCalculation({ example, systems, moreSystems, requirements, coverage, costs, questions, next }) {
    heading.textContent = example ? "Сводка учебного примера" : "Сводка текущего расчёта";
    source.textContent = "Данные из конструктора";
    const infrastructure = section("Системы и бизнес-процессы");
    if (systems.length) addList(infrastructure, systems);
    else addParagraph(infrastructure, "Добавьте оборудование или сервисы, которые нужно поддерживать.", "map-muted");
    if (moreSystems) addParagraph(infrastructure, `Остальные позиции (${moreSystems}) доступны в конструкторе.`, "map-muted");

    const terms = section("Введённые требования к поддержке");
    if (requirements.length) addList(terms, requirements);
    else addParagraph(terms, "Условия поддержки пока не указаны.", "map-muted");

    const options = section("Покрытие и затраты");
    addList(options, coverage);
    if (costs) addParagraph(options, costs, "map-muted");

    const sections = [infrastructure, terms, options];
    if (questions.length) {
      const openQuestions = section("Что проверить в расчёте");
      addList(openQuestions, questions);
      sections.push(openQuestions);
    }
    calculationNext.textContent = next.label;
    calculationNext.dataset.step = next.step;
    content.replaceChildren(...sections);
  }

  function render() {
    const calculation = globalThis.ServicePilotProposalReview?.consultationSummary?.();
    calculationActions.hidden = !calculation;
    quickTools.hidden = Boolean(calculation);
    if (calculation) {
      renderCalculation(calculation);
      return;
    }

    heading.textContent = "Карта быстрой консультации";
    source.textContent = "Данные из быстрых форм консультации";
    const office = readConfirmed();
    const sections = [];
    const systems = section("Системы и бизнес-процессы");
    const supported = [office.systems, ...equipment.items.map(formatEquipment)].filter(Boolean);
    const processes = [...new Set([office.processes, equipment.businessProcess].filter(Boolean))];
    if (supported.length) addList(systems, supported);
    if (processes.length) addParagraph(systems, `Процессы · ${processes.join(", ")}`);
    if (equipment.businessImpact) addParagraph(systems, `Последствия сбоя · ${equipment.businessImpact}`);
    if (supported.length || processes.length || equipment.businessImpact) sections.push(systems);

    const requirements = section("Введённые требования к поддержке");
    const terms = [
      office.users && `${office.users} польз.`,
      equipment.location && `Площадка · ${equipment.location}`,
      office.supportTerms && `График и реакция · ${office.supportTerms}`,
      equipment.sla && `Требуемый SLA · ${equipment.sla}`,
      equipment.supportStatus && `Текущий контракт · ${equipment.supportStatus}`,
      office.customTerms && "Смешанный график или гарантия восстановления",
    ].filter(Boolean);
    if (terms.length) {
      addList(requirements, terms);
      sections.push(requirements);
    }

    if (office.plan) {
      const coverage = section("Выбранный учебный пакет");
      const { name, price, support, reaction, visits, monitoring, users } = office.plan;
      addParagraph(coverage, `${name} · ${price} (учебный каталог)`);
      addParagraph(coverage, `${support} Реакция P1 — ${reaction.P1}. ${visits} ${monitoring}`);
      if (office.users && (Number(office.users) < users.min || Number(office.users) > users.max)) {
        addParagraph(coverage, "Число пользователей вне основного диапазона. Уточните применимость пакета.", "clarification");
      }
      sections.push(coverage);
    }

    if (comparison) {
      const costs = section(comparison.example ? "Сравнение затрат · учебный пример" : "Сравнение затрат");
      const { months, rows, threshold } = comparison;
      addParagraph(costs, `Прямые затраты за ${months} мес. · ${rows[1][1]} / ${rows[1][2]}`);
      addParagraph(costs, `Потери от простоя · ${rows[2][1]} / ${rows[2][2]}`);
      addParagraph(costs, threshold, rows[2].includes("Нет оценки") ? "clarification" : "map-muted");
      sections.push(costs);
    }
    if (!sections.length) {
      const empty = section("Данные пока не добавлены");
      addParagraph(empty, "Быстрые формы доступны в разделе «С чего начать». После заполнения конструктора здесь появится сводка расчёта.", "map-muted");
      sections.push(empty);
    }
    content.replaceChildren(...sections);
  }

  for (const plan of catalog.packages) mapForm.elements.package.add(new Option(plan.name, plan.id));
  mapForm.addEventListener("submit", (event) => event.preventDefault());
  mapForm.addEventListener("input", () => {
    render();
    document.querySelector("#equipment-result").replaceChildren();
  });
  toggle.addEventListener("click", () => {
    const expanded = map.toggleAttribute("data-open");
    toggle.setAttribute("aria-expanded", String(expanded));
    if (expanded) toggle.scrollIntoView({ block: "start" });
  });
  calculationNext.addEventListener("click", (event) => {
    event.preventDefault();
    globalThis.ServicePilotProposalReview?.openStep(Number(calculationNext.dataset.step));
  });
  document.addEventListener("servicepilot:view", ({ detail }) => {
    if (detail === "consultation") render();
  });
  render();

  return {
    readConfirmed,
    updateEquipment(value) {
      equipment = value;
      render();
    },
    updateComparison(value) {
      comparison = value;
      render();
    },
    reset() {
      mapForm.reset();
      map.querySelector("#map-confirmation").open = false;
      map.removeAttribute("data-open");
      toggle.setAttribute("aria-expanded", "false");
      render();
    },
  };
}

function setupEquipmentRequest(dialog, map) {
  const equipmentForm = dialog.querySelector("#equipment-form");
  const positions = dialog.querySelector("#equipment-positions");
  const addButton = dialog.querySelector("#add-equipment-position");
  const result = dialog.querySelector("#equipment-result");
  const template = document.querySelector("#equipment-position-template");
  const { equipment: groups } = globalThis.ServicePilotAdvisory.knowledge;

  function readEquipment() {
    const data = new FormData(equipmentForm);
    const items = Array.from(positions.children, (position) => {
      const item = readFields(position);
      item.group = item.group ? groups[Number(item.group)].name : "";
      const quantity = Number(item.quantity);
      item.quantity = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
      return item;
    }).filter((item) => Object.values(item).some(Boolean));
    return {
      items,
      location: data.get("location").trim(),
      supportStatus: data.get("supportStatus").trim(),
      sla: data.get("sla").trim(),
      businessProcess: data.get("businessProcess").trim(),
      businessImpact: data.get("businessImpact").trim(),
    };
  }

  function updateRequest() {
    result.replaceChildren();
    map?.updateEquipment(readEquipment());
  }

  function updatePositions() {
    Array.from(positions.children).forEach((position, index) => {
      position.querySelector("legend").textContent = `Позиция ${index + 1}`;
      const removeButton = position.querySelector("[data-remove-position]");
      removeButton.hidden = positions.children.length === 1;
      removeButton.setAttribute("aria-label", `Удалить позицию ${index + 1}`);
    });
    updateRequest();
  }

  function addPosition() {
    const position = template.content.firstElementChild.cloneNode(true);
    const group = position.elements.group;
    const prompt = position.querySelector(".position-check");
    groups.forEach(({ name }, index) => group.add(new Option(name, String(index))));
    group.addEventListener("input", () => {
      prompt.hidden = group.value === "";
      prompt.textContent = prompt.hidden ? "" : groups[Number(group.value)].check;
    });
    position.querySelector("[data-remove-position]").addEventListener("click", () => {
      const next = position.nextElementSibling || position.previousElementSibling;
      position.remove();
      updatePositions();
      next.elements.group.focus();
    });
    positions.append(position);
    updatePositions();
    return position;
  }

  addPosition();
  addButton.addEventListener("click", () => addPosition().elements.group.focus());
  dialog.querySelector("#close-equipment-request").addEventListener("click", () => dialog.close());

  equipmentForm.addEventListener("input", (event) => {
    event.target.setCustomValidity("");
    updateRequest();
  });

  equipmentForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const invalidField = Array.from(equipmentForm.querySelectorAll("[name=quantity]")).find((field) =>
      field.value && !Number.isSafeInteger(field.valueAsNumber));
    if (invalidField) {
      invalidField.setCustomValidity("Укажите целое количество оборудования.");
      invalidField.reportValidity();
      return;
    }

    const data = readEquipment();
    const office = map?.readConfirmed() || {};
    if (!data.items.length && !data.businessProcess && !data.businessImpact && !data.sla &&
        !office.systems && !office.processes && !office.users && !office.supportTerms && !office.customTerms) {
      const hint = document.createElement("p");
      hint.className = "clarification";
      hint.setAttribute("role", "status");
      hint.textContent = "Укажите хотя бы одну систему или потребность бизнеса, чтобы сформировать заявку.";
      result.replaceChildren(hint);
      return;
    }
    const items = data.items.map((item, index) => `${index + 1}. ${formatEquipment(item)}`);
    const processes = [...new Set([office.processes, data.businessProcess].filter(Boolean))].join("; ");
    const terms = [office.supportTerms, data.sla].filter(Boolean).join("; ");
    const text = [
      data.items.length ? "Заявка на поддержку оборудования" : "Заявка на оценку IT-поддержки",
      `Город или площадка: ${data.location || NEEDS_CLARIFICATION}`,
      office.systems && `Системы и сервисы: ${office.systems}`,
      office.users && `Количество пользователей: ${office.users}`,
      office.plan && `Стандартный пакет для проверки: ${office.plan.name}`,
      ...(items.length ? ["Оборудование:", ...items] : []),
      `Бизнес-процессы: ${processes || NEEDS_CLARIFICATION}`,
      `Последствия сбоя и допустимый простой: ${data.businessImpact || NEEDS_CLARIFICATION}`,
      `Текущая гарантия или контракт: ${data.supportStatus || NEEDS_CLARIFICATION}`,
      `Требуемые условия поддержки (SLA): ${terms || NEEDS_CLARIFICATION}`,
      office.customTerms && "Смешанный график или гарантия восстановления требуют индивидуальной оценки.",
      "Следующий шаг: передать заявку менеджеру для оценки условий и стоимости.",
    ].filter(Boolean).join("\n");
    const actions = createCopyActions(text, {
      buttonLabel: "Скопировать заявку",
      fieldLabel: "Подготовленная заявка для менеджера",
      successMessage: "Заявка скопирована.",
      fallbackMessage: "Заявка выделена. Скопируйте её из поля.",
      showText: true,
    });
    addDiscussionAction(actions, dialog, `Помоги подобрать поддержку под эту заявку и объясни, какие сведения важнее всего уточнить.\n\n${text}`);
    result.replaceChildren(actions);
    actions.querySelector("button").focus();
  });

  return () => {
    equipmentForm.reset();
    positions.replaceChildren();
    addPosition();
  };
}

function setupTco(dialog, map) {
  const costForm = dialog.querySelector("#tco-form");
  const optionList = dialog.querySelector("#tco-options");
  const result = dialog.querySelector("#tco-result");
  const template = document.querySelector("#tco-option-template");
  const exampleNotice = dialog.querySelector("#tco-example-notice");
  const optionNames = ["Текущая схема", "Альтернатива"];
  const money = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
  const hours = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
  const readNumber = (field) => field.value === "" ? null : field.valueAsNumber;
  const formatCost = (value) => value === null ? "Нет оценки" : `${money.format(value)} ₽`;
  let hasCalculated = false;

  const options = optionNames.map((name) => {
    const option = template.content.firstElementChild.cloneNode(true);
    option.querySelector("legend").textContent = name;
    optionList.append(option);
    return option;
  });
  dialog.querySelector("#close-tco").addEventListener("click", () => dialog.close());
  costForm.addEventListener("input", (event) => {
    event.target.setCustomValidity("");
    if (hasCalculated) renderComparison(false);
  });

  function reset() {
    costForm.reset();
    for (const field of costForm.querySelectorAll("input")) field.setCustomValidity("");
    exampleNotice.hidden = true;
    hasCalculated = false;
    result.replaceChildren();
    map?.updateComparison(null);
  }

  dialog.querySelector("#clear-tco").addEventListener("click", reset);
  dialog.querySelector("#load-tco-example").addEventListener("click", () => {
    reset();
    const example = [
      { contract: 45000, operations: 50000, oneTime: 25000, repairs: 35000, downtimeHours: 40 },
      { contract: 75000, operations: 45000, oneTime: 35000, repairs: 15000, downtimeHours: 18 },
    ];
    costForm.elements.downtimeRate.value = 15000;
    options.forEach((option, index) => {
      for (const field of option.elements) field.value = example[index][field.name];
    });
    exampleNotice.hidden = false;
    hasCalculated = true;
    renderComparison(true);
  });
  costForm.addEventListener("submit", (event) => {
    event.preventDefault();
    hasCalculated = true;
    renderComparison(true);
  });

  function renderComparison(focusResult) {
    const invalid = Array.from(costForm.querySelectorAll("input")).find((field) =>
      !field.validity.valid ||
      (field.name !== "downtimeHours" && field.value !== "" && !Number.isSafeInteger(field.valueAsNumber)));
    if (invalid) {
      result.replaceChildren();
      map?.updateComparison(null);
      if (focusResult) {
        if (invalid.validity.valid) invalid.setCustomValidity("Укажите целое число в допустимом диапазоне.");
        invalid.reportValidity();
      }
      return;
    }
    const months = readNumber(costForm.elements.months);
    const rate = readNumber(costForm.elements.downtimeRate);
    const optionData = options.map((option) =>
      Object.fromEntries(Array.from(option.elements, (field) => [field.name, readNumber(field)])));
    let comparison;
    try {
      comparison = globalThis.ServicePilotAdvisory.compareTco(months, optionData, rate);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      result.textContent = error.message;
      map?.updateComparison(null);
      return;
    }
    const { estimates, breakEvenHours, higherCost } = comparison;
    const example = !exampleNotice.hidden;

    const rows = [
      ["Показатель", ...optionNames],
      ["Прямые затраты", ...estimates.map(({ direct }) => formatCost(direct))],
      ["Оценка потерь от простоя", ...estimates.map(({ downtime }) => formatCost(downtime))],
      ["Итого с учётом простоя", ...estimates.map(({ total }) => formatCost(total))],
    ];
    const heading = document.createElement("h3");
    heading.textContent = `Расчёт за ${months} мес.${example ? " · учебный пример" : ""}`;
    const table = document.createElement("table");
    table.className = "tco-results-table";
    const header = table.createTHead().insertRow();
    const body = table.createTBody();
    rows.forEach((values, index) => {
      const row = index === 0 ? header : body.insertRow();
      values.forEach((value, column) => {
        const isHeader = index === 0 || column === 0;
        const cell = document.createElement(isHeader ? "th" : "td");
        if (isHeader) cell.scope = index === 0 ? "col" : "row";
        cell.textContent = value;
        row.append(cell);
      });
    });

    const note = document.createElement("p");
    note.className = "tco-threshold";
    if (higherCost === null) {
      note.textContent = "Прямые затраты равны. Порог для компенсации разницы не нужен.";
    } else if (rate === null) {
      note.textContent = "Порог окупаемости требует оценки потерь за час простоя.";
      note.className = "clarification";
    } else if (rate === 0) {
      note.textContent = "При нулевых потерях за час сокращение простоя не компенсирует разницу затрат.";
    } else {
      const formatted = breakEvenHours < 0.01 ? "менее 0,01 ч" : `примерно ${hours.format(breakEvenHours)} ч`;
      note.textContent = `Порог окупаемости · вариант «${optionNames[higherCost]}» должен сократить простой за этот период на ${formatted}, чтобы покрыть разницу прямых затрат.`;
    }
    const breakdown = rows.slice(1).map(([label, current, alternative]) =>
      `${label}: текущая схема — ${current}, альтернатива — ${alternative}.`);
    const assumptions = optionData.map(({ contract, operations, oneTime, repairs, downtimeHours }, index) => {
      const downtime = downtimeHours === null ? "нет оценки" : `${hours.format(downtimeHours)} ч`;
      return `${optionNames[index]}: договоры ${formatCost(contract)}/мес., эксплуатация ${formatCost(operations)}/мес., разовые закупки и внедрение ${formatCost(oneTime)}, ремонт и выезды вне договора ${formatCost(repairs)}, простой за период — ${downtime}.`;
    });
    const downtimeRate = rate === null ? "Потери от простоя за час: нет оценки." : `Потери от простоя за час: ${formatCost(rate)}.`;
    const text = [
      heading.textContent,
      example && "Все цифры условные, даже если они отредактированы.",
      ...assumptions, downtimeRate, ...breakdown, note.textContent,
    ].filter(Boolean).join("\n");
    const actions = createCopyActions(text, {
      buttonLabel: "Скопировать расчёт",
      fieldLabel: "Расчёт TCO для ручного копирования",
      successMessage: "Расчёт скопирован.",
      fallbackMessage: "Расчёт выделен. Скопируйте его из поля.",
    });
    addDiscussionAction(actions, dialog, `Сравни эти варианты поддержки с учётом требований в текущем диалоге. Объясни, какие расходы и допущения влияют на вывод.\n\n${text}`);
    result.replaceChildren(heading, table, note, actions);
    map?.updateComparison({ months, rows, example, threshold: note.textContent });
    if (focusResult) actions.querySelector("button").focus();
  }

  return reset;
}

function createStatusMessage(text) {
  const status = document.createElement("div");
  status.className = "status-message";
  status.setAttribute("role", "status");

  const bubble = document.createElement("div");
  bubble.className = "status-bubble";

  const dots = document.createElement("span");
  dots.className = "status-dots";
  dots.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 3; index += 1) {
    dots.append(document.createElement("span"));
  }

  const label = document.createElement("span");
  label.className = "status-text";
  label.textContent = text;

  bubble.append(dots, label);
  status.append(bubble);
  messagesElement.append(status);
  scrollToLatest();

  return { status, label };
}

async function readChatEvents(response, onEvent, signal) {
  if (!response.body) {
    throw new Error("Streaming response is unavailable");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const cancelReader = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancelReader, { once: true });
  try {
    signal.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      buffer += decoder.decode(value, { stream: !done });

      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.trim()) onEvent(JSON.parse(line));
      }

      if (done) break;
    }

    if (buffer.trim()) onEvent(JSON.parse(buffer));
  } finally {
    signal.removeEventListener("abort", cancelReader);
    reader.releaseLock();
  }
}

function resizeInput() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
}

const transferHint = document.querySelector("#chat-to-proposal-hint");
const consultationIntro = document.querySelector("#consultation-intro");
const consultationHeading = document.querySelector("#chat-heading");
const consultationConstructor = document.querySelector("#consultation-constructor");
const consultationReset = document.querySelector("#consultation-reset");
const consultationChatTools = document.querySelector("#consultation-chat-tools");
const consultationActionHeading = document.querySelector("#consultation-action-heading");
const consultationCalculationActions = document.querySelector("#consultation-calculation-actions");
const consultationNewActions = document.querySelector("#consultation-new-actions");
const consultationRecalculate = document.querySelector("#consultation-recalculate");
const initialConsultationIntro = consultationIntro?.textContent;

function updateProposalTransferAction() {
  if (!transferButton) return;
  const proposal = globalThis.ServicePilotProposalReview;
  const canPopulate = proposal?.canPopulateFromChat?.() ?? true;
  transferButton.hidden = !canPopulate;
  transferButton.disabled = !canPopulate || isSending || !conversation.some(({ role }) => role === "user");
  if (transferHint) transferHint.hidden = !canPopulate;
  if (!consultationIntro) return;
  const { active = false, example = false } = proposal?.consultationState?.() ?? {};
  consultationIntro.textContent = active
    ? "При отправке вопроса AI получит актуальные данные конструктора — оборудование, требования SLA и затраты. Правки вносите в конструкторе."
    : initialConsultationIntro;
  consultationHeading.textContent = example ? "Чат по учебному примеру" : active ? "Чат по текущему расчёту" : "Чат по новой задаче";
  consultationConstructor.textContent = example ? "К учебному примеру" : active ? "К текущему расчёту" : "Открыть конструктор";
  consultationReset.hidden = example;
  consultationChatTools.hidden = !conversation.length;
  consultationActionHeading.textContent = example ? "Действия по учебному примеру" : active ? "Действия по текущему расчёту" : "С чего начать";
  consultationCalculationActions.hidden = !active;
  consultationNewActions.hidden = active;
  consultationRecalculate.hidden = !active;
  if (!conversation.length) {
    const greeting = messagesElement.firstElementChild.querySelector(".bubble");
    const text = active ? "Что хотите уточнить по расчёту? Например, спросите о покрытии оборудования, сроках SLA или причинах разницы в затратах."
      : initialGreeting.querySelector(".bubble").textContent;
    if (greeting.textContent !== text) greeting.textContent = text;
  }
}

function setSending(value) {
  isSending = value;
  input.disabled = value;
  sendButton.disabled = value;
  sendButton.setAttribute("aria-busy", String(value));
  updateProposalTransferAction();
}

async function sendMessage(text) {
  const id = ++requestId;
  const controller = new AbortController();
  activeController = controller;
  const isCurrent = () => id === requestId;
  conversation.push({ role: "user", content: text });
  createMessage("user", text);
  const { status: statusMessage, label: statusText } = createStatusMessage(WAITING_MESSAGE);
  setSending(true);

  try {
    const context = globalThis.ServicePilotProposalReview?.consultationContext?.();
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: conversation.slice(-24), context }),
      signal: controller.signal,
    });
    if (!isCurrent()) {
      await response.body?.cancel().catch(() => {});
      return;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Chat request failed");
    }

    let reply = "";
    let summary = "";
    let requestError = "";
    await readChatEvents(response, (event) => {
      if (!isCurrent()) return;
      if (event.type === "status" && event.status === "retrying") {
        statusText.textContent = RETRYING_MESSAGE;
        scrollToLatest();
      } else if (event.type === "reply" && typeof event.reply === "string") {
        reply = event.reply.trim();
        summary = typeof event.summary === "string" ? event.summary.trim() : "";
      } else if (event.type === "error") {
        requestError = event.error || ERROR_MESSAGE;
      }
    }, controller.signal);

    if (!isCurrent()) return;

    if (requestError || !reply) {
      throw new Error(requestError || "Empty API response");
    }

    statusMessage.remove();
    conversation.push({ role: "assistant", content: reply });
    createMessage("assistant", reply, { summary });
  } catch (error) {
    if (!isCurrent()) return;
    console.error("Chat request failed:", error);
    statusMessage.remove();
    createMessage("assistant", ERROR_MESSAGE, { error: true });
  } finally {
    if (isCurrent()) {
      activeController = null;
      setSending(false);
      input.focus();
    }
  }
}

async function extractProposalFromChat() {
  if (isSending || !conversation.some(({ role }) => role === "user") ||
      globalThis.ServicePilotProposalReview?.canPopulateFromChat?.() === false) return;
  const id = ++requestId;
  const controller = new AbortController();
  activeController = controller;
  const messages = [];
  let remaining = 16000;
  for (const { role, content } of conversation.slice(-24).reverse()) {
    const bounded = content.slice(0, 4000);
    if (bounded.length > remaining) break;
    messages.unshift({ role, content: bounded });
    remaining -= bounded.length;
  }
  transferStatus.hidden = false;
  transferStatus.textContent = "AI раскладывает сведения из диалога по полям…";
  setSending(true);
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "proposal-fields", messages }),
      signal: controller.signal,
    });
    if (id !== requestId) {
      await response.body?.cancel().catch(() => {});
      return;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Не удалось подготовить данные. Попробуйте ещё раз.");
    }
    let intake;
    let requestError;
    await readChatEvents(response, (event) => {
      if (id !== requestId) return;
      if (event.type === "proposal-fields") intake = event.data;
      if (event.type === "error") requestError = event.error;
      if (event.type === "status" && event.status === "retrying") transferStatus.textContent = RETRYING_MESSAGE;
    }, controller.signal);
    if (id !== requestId) return;
    if (!intake || requestError) throw new Error(requestError || "AI не вернул данные для заполнения.");
    transferStatus.hidden = true;
    globalThis.ServicePilotProposalReview.open(intake);
  } catch (error) {
    if (id !== requestId) return;
    transferStatus.hidden = false;
    transferStatus.textContent = error.message || "Не удалось подготовить данные. Попробуйте ещё раз.";
  } finally {
    if (id === requestId) {
      activeController = null;
      setSending(false);
    }
  }
}

transferButton?.addEventListener("click", extractProposalFromChat);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSending) return;

  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  if (draftStatus) draftStatus.textContent = "";
  resizeInput();
  await sendMessage(text);
});

input.addEventListener("input", resizeInput);
newConversationButton.addEventListener("click", () => startNewConversation({ resetTools: false }));
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});

const mapElement = document.querySelector("#support-map");
const supportMap = mapElement && setupSupportMap(mapElement);
const equipmentDialog = document.querySelector("#equipment-request");
const resetEquipment = equipmentDialog && setupEquipmentRequest(equipmentDialog, supportMap);
const tcoDialog = document.querySelector("#tco-dialog");
const resetTco = tcoDialog && setupTco(tcoDialog, supportMap);
if (mapElement) {
  for (const button of document.querySelectorAll("[data-open-dialog]")) {
    button.addEventListener("click", () => document.getElementById(button.dataset.openDialog).showModal());
  }
  const consultationPrompts = {
    "draft-support-package": "Помоги подобрать пакет поддержки для моей ИТ-инфраструктуры. Какие сведения о системах, их критичности и условиях обслуживания нужны для выбора?",
    "draft-calculation-equipment": "Разберите оборудование и зависимые процессы из текущего расчёта. Назовите главные риски отказа, что известно о резерве и какие проверки стоит сделать до выбора поддержки.",
    "draft-calculation-sla": "Разберите введённые требования SLA и покрытие вариантов из текущего расчёта. Какие разрывы видны и какие условия нужно подтвердить у исполнителя? Разделяйте реакцию, прибытие инженера, восстановление и допустимую потерю данных.",
  };
  for (const [id, question] of Object.entries(consultationPrompts)) {
    document.getElementById(id).addEventListener("click", () => prepareDraft(question, draftStatus));
  }
}
