(function () {
  const {
    assetTitle, buildProposal, coverageLabels, optionNames, requirements, severityLabels,
  } = globalThis.ServicePilotProposal;
  const { equipment } = globalThis.ServicePilotAdvisory.knowledge;
  const form = document.querySelector("#proposal-form");
  const assetList = form.querySelector("#proposal-assets");
  const coverageList = form.querySelector("#proposal-asset-coverage");
  const requirementsList = form.querySelector("#proposal-requirements");
  const summary = form.querySelector("#proposal-summary");
  const report = form.querySelector("#proposal-report");
  const exportTools = form.querySelector("#proposal-export");
  const steps = Array.from(form.querySelectorAll("[data-step]"));
  const panels = Array.from(form.querySelectorAll("[data-panel]"));
  const addAssetButton = form.querySelector("#proposal-add-asset");
  const next = form.querySelector("#proposal-next");
  const back = form.querySelector("#proposal-back");
  const numbers = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
  const fallbackLabels = { tested: "Обход проверен", untested: "Обход не проверен", none: "Обхода нет", unknown: "Обход уточняется" };
  const contractLabels = { active: "Действует", ending: "Скоро заканчивается", expired: "Закончился", unknown: "Уточняется" };
  const costFields = [
    { name: "contract", label: "Договоры и подписки, ₽/мес." },
    { name: "operations", label: "Внутренняя эксплуатация, ₽/мес." },
    { name: "oneTime", label: "Внедрение и закупки, ₽ за период" },
    { name: "repairs", label: "Ремонт, детали и выезды вне договора, ₽ за период" },
    { name: "downtimeHours", label: "Простой процесса, ч за период", hint: "Оцените часы, когда процесс теряет работоспособность. Одновременный простой зависимых систем считайте один раз." },
    { name: "downtimeSource", label: "Основание оценки простоя", hint: "Для текущей схемы подойдут данные инцидентов, для целевой — испытания, статистика или явно указанное допущение." },
  ];
  const tips = [
    "Для первого прохода достаточно указать одну систему и процесс, который от неё зависит.",
    "Отметьте разрывы и неизвестные условия. Цена имеет смысл только рядом с покрытием.",
    "При неизвестной цене простоя можно сравнить прямые расходы. Порог окупаемости появится после оценки потерь за час.",
    "Используйте вывод и матрицу для выбора сценария или запроса точного предложения у исполнителя.",
  ];
  const nextSteps = [
    ["К условиям поддержки", "Дальше вы отметите, что должен покрывать каждый вариант."],
    ["К расчёту затрат", "Дальше сравните расходы и возможные потери от простоя."],
    ["Сформировать предложение", "Вы увидите вывод, матрицу покрытия и расчёт, которые можно сохранить."],
    ["Уточнить расчёт", "Измените предположения и заново проверьте вывод."],
  ];
  let step = 0;
  let example = false;
  let dirty = false;
  const rows = new Map();

  function element(tag, text = "", className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function field(text, control, hint) {
    const label = element("label", text, "proposal-field");
    if (hint) label.append(element("small", hint));
    label.append(control);
    return label;
  }

  function control(name, type, attributes = {}) {
    const input = element("input");
    Object.assign(input, { name, type, ...attributes });
    return input;
  }

  function readNumber(input) {
    return input.value === "" ? null : input.valueAsNumber;
  }

  function statusControls(labels) {
    const layout = element("div", "", "proposal-fields");
    const selects = optionNames.map((name) => {
      const select = element("select");
      select.setAttribute("aria-label", `${labels} · ${name}`);
      for (const [value, label] of Object.entries(coverageLabels)) select.add(new Option(label, value));
      layout.append(field(name, select));
      return select;
    });
    return { layout, selects };
  }

  const sources = optionNames.map((name, index) => {
    const input = control(`source${index}`, "text", { maxLength: 400 });
    form.querySelector("#proposal-sources").append(field(`Источник условий и цены · ${name}`, input,
      "Например, договор и смета с датой. Если это допущение, укажите его явно, а соответствие оставьте на подтверждении."));
    return input;
  });

  const targetFields = requirements.map((requirement) => {
    const { id, name, choices, unit } = requirement;
    const group = element("fieldset", "", "proposal-subcard");
    const input = choices ? element("select") : control(id, "number", { min: id === "dataLoss" ? 0 : 0.01, step: "any" });
    if (choices) {
      input.name = id;
      input.add(new Option("Не задан", ""));
      for (const value of choices) input.add(new Option(value, value));
    }
    const statuses = statusControls(name);
    statuses.layout.classList.add("proposal-requirement-status");
    group.append(element("legend", name), field(unit ? `Максимум, ${unit}` : "Требуемый режим", input), statuses.layout);
    requirementsList.append(group);
    return { id, input, statuses };
  });

  const costOptions = optionNames.map((name, index) => {
    const group = element("fieldset", "", "proposal-subcard");
    group.append(element("legend", name));
    const inputs = new Map(costFields.map(({ name: key, label, hint }) => {
      const type = key === "downtimeSource" ? "text" : "number";
      const input = control(`cost${index}-${key}`, type, type === "text"
        ? { maxLength: 400 }
        : { min: 0, step: key === "downtimeHours" ? "any" : 1 });
      group.append(field(label, input, hint));
      return [key, input];
    }));
    form.querySelector("#proposal-cost-options").append(group);
    return inputs;
  });

  function readAsset(asset, { statuses, workInput }) {
    const values = Object.fromEntries(Array.from(asset.elements)
      .filter(({ name }) => name).map((input) => [input.name, input.value.trim()]));
    values.quantity = readNumber(asset.elements.quantity);
    values.statuses = statuses.selects.map((select) => select.value);
    values.work = workInput.value.trim();
    return values;
  }

  function hasAsset({ family, vendor, model, quantity, location, process, impact, severity, fallback, contract }) {
    return [family, vendor, model, quantity, location, process, impact].some(Boolean) ||
      [severity, fallback, contract].some((value) => value !== "unknown");
  }

  function readItems() {
    return Array.from(rows, ([asset, row]) => readAsset(asset, row)).filter(hasAsset);
  }

  function readTargets() {
    return Object.fromEntries(targetFields.map(({ id, input, statuses }) => [id, {
      value: input.type === "number" ? readNumber(input) : input.value,
      statuses: statuses.selects.map((select) => select.value),
    }]));
  }

  function readProposal() {
    return {
      items: readItems(),
      targets: readTargets(),
      sources: sources.map((input) => input.value.trim()),
      scopeNote: form.elements.scopeNote.value.trim(),
      customer: form.elements.customer.value.trim(),
      economy: {
        months: readNumber(form.elements.months),
        downtimeRate: readNumber(form.elements.downtimeRate),
        rateSource: form.elements.rateSource.value.trim(),
        downtimeScope: form.elements.downtimeScope.value.trim(),
        likeForLike: form.elements.likeForLike.checked,
        options: costOptions.map((option) => Object.fromEntries(Array.from(option, ([key, input]) =>
          [key, input.type === "number" ? readNumber(input) : input.value.trim()]))),
      },
    };
  }

  function addAsset(values = {}, coverage = []) {
    const asset = document.querySelector("#proposal-asset-template").content.firstElementChild.cloneNode(true);
    const family = asset.elements.family;
    for (const { id, name } of equipment) family.add(new Option(name, id));
    for (const [key, value] of Object.entries(values)) {
      if (key !== "work") asset.elements[key].value = value ?? "";
    }
    const remove = asset.querySelector("[data-remove-asset]");
    const review = element("fieldset", "", "proposal-subcard");
    const reviewTitle = element("legend");
    const reviewHint = element("p", "", "proposal-help");
    const statuses = statusControls("Покрытие позиции");
    const workInput = element("textarea");
    Object.assign(workInput, { rows: 2, maxLength: 600, value: values.work || "" });
    const workField = field("Какие работы нужны по этой системе", workInput, "Укажите проверяемый объём: например, следить за контроллерами круглосуточно, заменить диск на площадке, проверить переключение.");
    coverage.forEach((value, index) => { statuses.selects[index].value = value; });
    review.append(reviewTitle, reviewHint, workField, statuses.layout);
    coverageList.append(review);
    rows.set(asset, { review, reviewTitle, reviewHint, statuses, workInput });
    remove.addEventListener("click", () => {
      const adjacent = asset.nextElementSibling || asset.previousElementSibling;
      rows.delete(asset);
      asset.remove();
      review.remove();
      if (!rows.size) addAsset();
      dirty = true;
      updateOverview();
      (adjacent?.elements.family || addAssetButton).focus();
    });
    assetList.append(asset);
    return asset;
  }

  function updateOverview() {
    let count = 0;
    for (const [asset, row] of rows) {
      count++;
      asset.querySelector("legend").textContent = `Система ${count}`;
      asset.querySelector("[data-remove-asset]").setAttribute("aria-label", `Удалить систему ${count}`);
      const item = readAsset(asset, row);
      const group = equipment.find(({ id }) => id === item.family);
      asset.querySelector("[data-family-hint]").textContent = group?.check ||
        "Выберите группу, чтобы увидеть вопросы по этому оборудованию.";
      row.review.hidden = !hasAsset(item);
      row.reviewTitle.textContent = `Система ${count} · ${assetTitle(item)}`;
      row.reviewHint.textContent = group?.advice || "Укажите тип на первом шаге, чтобы получить подсказку по работам.";
      row.statuses.selects.forEach((select, option) =>
        select.setAttribute("aria-label", `Система ${count} · ${optionNames[option]}`));
    }
    const items = readItems();
    form.querySelector("#proposal-no-coverage").hidden = items.length > 0;
    const targets = readTargets();
    for (const { id, statuses } of targetFields) {
      const { value } = targets[id];
      statuses.layout.hidden = value === null || value === "";
    }
    const overview = form.querySelectorAll("#proposal-overview dd");
    overview[0].textContent = items.length;
    overview[1].textContent = items.filter(({ severity }) => severity === "stop").length;
    overview[2].textContent = Object.values(targets).filter(({ value }) => value !== null && value !== "").length;
    form.querySelector("#proposal-mode").textContent = example ? "Учебный пример · условные данные" : "Свой сценарий";
    form.querySelector("#proposal-tip").textContent = tips[step];
  }

  function section(title) {
    const card = element("section", "", "proposal-block");
    card.append(element("h4", title));
    report.append(card);
    return card;
  }

  function status(value) {
    const item = element("span", coverageLabels[value], "proposal-status");
    item.dataset.status = value;
    return item;
  }

  function table(heading, rows) {
    const node = element("table");
    const header = node.createTHead().insertRow();
    for (const label of heading) {
      const cell = element("th", label);
      cell.scope = "col";
      header.append(cell);
    }
    const body = node.createTBody();
    for (const [label, ...values] of rows) {
      const row = body.insertRow();
      const head = element("th", label);
      head.scope = "row";
      row.append(head);
      for (const value of values) {
        const cell = row.insertCell();
        cell.append(value instanceof Node ? value : String(value));
      }
    }
    return node;
  }

  function list(values) {
    const items = element("ul");
    for (const value of values) items.append(element("li", value));
    return items;
  }

  function rubles(value) {
    return value == null ? "Нет оценки" : `${numbers.format(value)} ₽`;
  }

  function hours(value) {
    if (value == null) return "Нет оценки";
    return value > 0 && value < 0.01 ? "Менее 0,01 ч" : `${numbers.format(value)} ч`;
  }

  function renderMetrics({ estimates, breakEvenHours, improvement }) {
    const metrics = element("div", "", "proposal-metrics");
    const directDelta = estimates[1].direct - estimates[0].direct;
    const metricsData = [
      [rubles(Math.abs(directDelta)), directDelta > 0 ? "Доплата за целевую поддержку" :
        directDelta < 0 ? "Снижение прямых затрат в целевой схеме" : "Разница прямых затрат"],
      [breakEvenHours === null && directDelta === 0 ? "Не нужен" : hours(breakEvenHours), "Порог окупаемости"],
      [rubles(improvement === null ? null : Math.abs(improvement)), improvement > 0 ? "Расчётная экономия" :
        improvement < 0 ? "Целевая схема дороже" : "Разница с учётом простоя"],
    ];
    for (const [value, label] of metricsData) {
      const metric = element("div", "", "proposal-metric");
      metric.append(element("b", value), element("span", label));
      metrics.append(metric);
    }
    return metrics;
  }

  function renderCosts(data, costs) {
    const { months, downtimeRate, options, likeForLike, rateSource, downtimeScope } = data.economy;
    const card = section(`Экономика за ${months ?? "неуказанный период"} мес.`);
    const labels = ["Показатель", ...optionNames];
    card.append(element("p", `Объём оценки простоя: ${downtimeScope || "требует уточнения"}.`));
    if (costs.error) card.append(element("p", costs.error, "proposal-sample-mark"));
    const assumptions = costFields.map(({ name, label }) => [label, ...options.map((option) => {
      if (name === "downtimeSource") return option[name] || "Требует уточнения";
      return name === "downtimeHours" ? hours(option[name]) : rubles(option[name]);
    })]);
    if (costs.estimates) {
      const { estimates, breakEvenHours, higherCost } = costs;
      card.append(table(labels, [
        ["Прямые затраты", ...estimates.map(({ direct }) => rubles(direct))],
        ["Оценка потерь от простоя", ...estimates.map(({ downtime }) => rubles(downtime))],
        ["Итого с простоем", ...estimates.map(({ total }) => rubles(total))],
      ]));
      if (breakEvenHours !== null) {
        card.append(element("p", `«${optionNames[higherCost]}» должна сократить простой за этот период примерно на ${hours(breakEvenHours).toLowerCase()}, чтобы покрыть разницу прямых затрат.`));
      } else if (higherCost !== null && downtimeRate === 0) {
        card.append(element("p", "При нулевой оценке потерь сокращение простоя не окупит доплату."));
      }
      if (options.every(({ downtimeHours }) => downtimeHours !== null)) {
        const reduction = options[0].downtimeHours - options[1].downtimeHours;
        const change = reduction > 0 ? `сокращение на ${hours(reduction)}` : reduction < 0 ? `рост на ${hours(-reduction)}` : "одинаковая длительность";
        card.append(element("p", `Изменение простоя в целевой схеме по допущениям: ${change}.`));
        if (breakEvenHours !== null) {
          const higher = options[higherCost].downtimeHours;
          const lower = options[1 - higherCost].downtimeHours;
          const buffer = lower - higher - breakEvenHours;
          const relation = buffer >= 0 ? "выше" : "ниже";
          card.append(element("p", `Предполагаемое сокращение простоя у более дорогого варианта ${relation} порога на ${hours(Math.abs(buffer)).toLowerCase()}.`));
        }
      }
    } else {
      card.append(element("p", "Для полного сравнения нужны прямые расходы по обоим вариантам. Введите 0 там, где затрат нет."));
    }
    card.append(element("p", `Потери за час: ${rubles(downtimeRate)}. Основание: ${rateSource || "требует уточнения"}.`),
      element("p", likeForLike ? "Сопоставимость объёма, периода и учёта НДС отмечена пользователем." : "Сопоставимость вариантов пока не подтверждена."),
      table(labels, assumptions),
      element("p", "Прямые затраты = (договоры + эксплуатация) × месяцы + закупки и внедрение + расходы вне договора. Потери = часы простоя × потери за час. Прогноз зависит от введённых оценок."));
  }

  function renderReport() {
    const data = readProposal();
    const { assets, targets, coverage, costs, decision } = buildProposal(data);
    summary.replaceChildren();
    report.replaceChildren();
    exportTools.hidden = !assets.length;
    if (!assets.length) {
      summary.append(element("p", "Добавьте хотя бы одну систему на первом шаге. Затем в предложении появятся рекомендации по работам и список вопросов к исполнителю.", "proposal-verdict"));
      return;
    }
    summary.append(element("h3", data.customer ? `Сервисное предложение · ${data.customer}` : "Сервисное предложение"));
    if (example) summary.append(element("p", "Учебный пример. Инфраструктура, цены, покрытие и простой условны.", "proposal-sample-mark"));
    const verdict = element("div", "", "proposal-verdict");
    verdict.dataset.tone = decision.tone;
    verdict.append(element("h4", decision.title), element("p", decision.next));
    const processes = [...new Set(assets.filter(({ item }) => item.severity === "stop")
      .map(({ item }) => item.process).filter(Boolean))];
    if (processes.length) verdict.append(element("p", `Под риском: ${processes.join(", ")}.`));
    const open = [...assets.map(({ title, statuses }) => ({ title, statuses })),
      ...targets.map(({ name, statuses }) => ({ title: name, statuses }))]
      .filter(({ statuses }) => statuses[1] !== "covered");
    if (open.length && open.length <= 6) {
      verdict.append(element("p", `Проверить для целевой схемы: ${open.map(({ title }) => title).join(", ")}.`));
    }
    summary.append(verdict);
    if (costs.estimates) summary.append(renderMetrics(costs));
    const matrix = section("Покрытие и обязательные условия");
    matrix.append(table(["Система или требование", ...optionNames], [
      ["Общая оценка", ...coverage.map(status)],
      ...assets.map(({ title, statuses, zone }, index) => [`${index + 1}. ${title} · ${zone}`, ...statuses.map(status)]),
      ...targets.map(({ name, value, statuses }) => [`${name} · ${value}`, ...statuses.map(status)]),
    ]));
    if (!targets.length) matrix.append(element("p", "Обязательные требования к критичному контуру пока не заданы."));
    matrix.append(list(data.sources.map((source, index) => `${optionNames[index]} · источник условий и цены: ${source || "требует уточнения"}.`)));
    if (data.scopeNote) matrix.append(element("p", data.scopeNote));
    renderCosts(data, costs);

    const services = section("Рекомендуемые работы и вопросы по системам");
    for (const [index, { title, group, zone, measures, questions, item }] of assets.entries()) {
      const block = element("article", "", "proposal-block");
      block.append(element("strong", `${index + 1}. ${title} · ${zone}`),
        element("p", `${group} · количество: ${item.quantity ?? "уточняется"} · площадка: ${item.location || "уточняется"}.`),
        element("p", `Процесс: ${item.process || "уточняется"}. ${severityLabels[item.severity]}. ${item.impact}`),
        element("p", `${fallbackLabels[item.fallback]}. Гарантия или контракт: ${contractLabels[item.contract].toLowerCase()}.`),
        element("p", `Требуемые работы: ${item.work || "требует уточнения"}.`),
        list([...measures, ...questions]));
      services.append(block);
    }
    services.append(element("p", "Предложение можно использовать для запроса цены и уточнения договора. Доступность работ и условия по конкретным моделям подтверждает исполнитель."));
    const actions = createCopyActions([summary.innerText, report.innerText].join("\n\n"), {
      buttonLabel: "Скопировать текст",
      fieldLabel: "Текст предложения для ручного копирования",
      successMessage: "Текст предложения скопирован.",
      fallbackMessage: "Текст выделен. Скопируйте его из поля.",
    });
    form.querySelector("#proposal-copy").replaceChildren(actions);
  }

  function showStep(index, { validate = true, focus = true } = {}) {
    if (validate) {
      const invalid = form.querySelector("input:invalid, select:invalid, textarea:invalid");
      if (invalid) {
        const invalidStep = Number(invalid.closest("[data-panel]").dataset.panel);
        showStep(invalidStep, { validate: false, focus: false });
        invalid.reportValidity();
        return;
      }
    }
    step = index;
    panels.forEach((panel, panelIndex) => { panel.hidden = index !== panelIndex; });
    steps.forEach((button, buttonIndex) => {
      if (index === buttonIndex) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    back.hidden = index === 0;
    next.textContent = nextSteps[index][0];
    form.querySelector("#proposal-next-hint").textContent = nextSteps[index][1];
    updateOverview();
    if (index === 3) renderReport();
    if (focus) {
      panels[index].querySelector("h2").focus({ preventScroll: true });
      form.scrollIntoView({ block: "start" });
    }
  }

  function reset() {
    form.reset();
    for (const input of sources) input.value = "";
    assetList.replaceChildren();
    coverageList.replaceChildren();
    rows.clear();
    for (const { input, statuses } of targetFields) {
      input.value = "";
      for (const select of statuses.selects) select.value = "pending";
    }
    addAsset();
    dirty = false;
    example = false;
  }

  function loadExample() {
    if (dirty && !window.confirm("Заменить текущий черновик учебным примером?")) return;
    reset();
    example = true;
    form.elements.customer.value = "Распределительный центр";
    form.elements.scopeNote.value = "Учебный сценарий: критичный контур отгрузки 24/7, офисные рабочие места в будни. Целевой выезд и восстановление требуют письменного подтверждения.";
    form.elements.downtimeRate.value = 15000;
    form.elements.downtimeScope.value = "Отгрузка заказов на складе";
    form.elements.rateSource.value = "Условная оценка: 12 000 ₽ невосстановимой маржи + 3 000 ₽ дополнительных расходов за час.";
    form.elements.likeForLike.checked = true;
    assetList.firstElementChild.remove();
    coverageList.firstElementChild.remove();
    rows.clear();
    addAsset({
      family: "compute", vendor: "HPE", model: "ProLiant DL560", quantity: 2, location: "Москва, склад",
      process: "Отгрузка заказов", severity: "stop", impact: "Останавливается обработка заданий на отгрузку.",
      fallback: "untested", contract: "ending",
      work: "Следить за узлами и утилизацией ресурсов 24/7. Обрабатывать тревоги и выполнять выездную замену согласованных деталей.",
    }, ["gap", "covered"]);
    addAsset({
      family: "storage", vendor: "HPE", model: "3PAR 8400", quantity: 2, location: "Москва, склад",
      process: "Отгрузка заказов", severity: "stop", impact: "Недоступны данные заказов. Время переключения на второй массив неизвестно.",
      fallback: "untested", contract: "expired",
      work: "Следить за дисками, контроллерами и репликацией 24/7. Обеспечить выезд, запас деталей и провести тест переключения.",
    }, ["gap", "pending"]);
    addAsset({
      family: "workplace", model: "Рабочие станции", quantity: 20, location: "Москва, офис",
      process: "Обработка документов", severity: "degraded", impact: "Сотрудник временно переходит на подменное рабочее место.",
      fallback: "tested", contract: "active",
      work: "Удалённая помощь в рабочие дни, выдача подменного рабочего места при аппаратном отказе.",
    }, ["covered", "covered"]);
    const conditions = [
      ["24/7", "gap", "covered"], [30, "gap", "covered"], [4, "pending", "pending"],
      [8, "pending", "pending"], [4, "pending", "pending"],
    ];
    targetFields.forEach(({ input, statuses }, index) => {
      const [value, current, target] = conditions[index];
      input.value = value;
      statuses.selects[0].value = current;
      statuses.selects[1].value = target;
    });
    sources[0].value = "Условный действующий договор и журнал инцидентов за 12 месяцев.";
    sources[1].value = "Условная предварительная смета. Покрытие СХД, прибытие и восстановление ожидают подтверждения.";
    const costValues = [
      { contract: 60000, operations: 30000, oneTime: 0, repairs: 120000, downtimeHours: 30, downtimeSource: "Учебный журнал: 30 ч простоя отгрузки за 12 месяцев." },
      { contract: 80000, operations: 35000, oneTime: 60000, repairs: 50000, downtimeHours: 8, downtimeSource: "Допущение после внедрения резерва. Проверить пробным переключением." },
    ];
    costOptions.forEach((inputs, index) => {
      for (const [key, input] of inputs) input.value = costValues[index][key];
    });
    showStep(3);
  }

  form.addEventListener("input", ({ target }) => {
    const targetField = targetFields.find(({ input }) => target === input);
    const asset = target.closest("#proposal-assets fieldset");
    const workRow = Array.from(rows.values()).find(({ workInput }) => workInput === target);
    const statuses = targetField?.statuses || rows.get(asset)?.statuses || workRow?.statuses;
    if (statuses?.selects.some(({ value }) => value !== "pending")) {
      statuses.selects.forEach((select) => { select.value = "pending"; });
    }
    dirty = true;
    updateOverview();
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  addAssetButton.addEventListener("click", () => {
    dirty = true;
    const asset = addAsset();
    updateOverview();
    asset.elements.family.focus();
  });
  form.querySelector("#proposal-reset").addEventListener("click", () => {
    if (dirty || example) {
      if (!window.confirm("Очистить черновик сервисного предложения?")) return;
    }
    reset();
    showStep(0);
  });
  document.querySelector("[data-load-example]").addEventListener("click", loadExample);
  steps.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
  next.addEventListener("click", () => showStep(step === 3 ? 2 : step + 1));
  back.addEventListener("click", () => showStep(step - 1, { validate: false }));
  form.querySelector("#proposal-discuss").addEventListener("click", () => {
    const data = readProposal();
    const proposal = buildProposal(data);
    const systems = proposal.assets.slice(0, 6).map(({ title, zone, item, statuses }) =>
      `${title} · ${zone} · ${item.process || "процесс уточняется"} · ${item.impact || "последствия уточняются"}. Покрытие целевой схемой: ${coverageLabels[statuses[1]]}.`);
    const terms = proposal.targets.map(({ name, value, statuses }) =>
      `${name} — ${value}, целевая схема: ${coverageLabels[statuses[1]]}.`);
    const message = [
      "Помоги проверить проект сервисного предложения. Назови до трёх конкретных вопросов к исполнителю или заказчику, которые могут изменить выбор. Объясни, какое решение зависит от каждого ответа. Не добавляй цены или обещания по SLA.",
      example && "Учебный пример, все данные условные.",
      ...systems, ...terms,
      proposal.assets.length > systems.length && "Включена часть систем из предложения.",
    ].filter(Boolean).join("\n");
    const status = form.querySelector("#proposal-discuss-status");
    status.hidden = false;
    status.textContent = "";
    prepareDraft(message.length > 3000 ? `${message.slice(0, 2980)}…` : message, status);
    status.hidden = !status.textContent;
  });

  form.querySelector("#proposal-print").addEventListener("click", () => {
    document.body.classList.add("proposal-printing");
    try {
      window.print();
    } finally {
      document.body.classList.remove("proposal-printing");
    }
  });

  reset();
  showStep(0, { focus: false });
})();
