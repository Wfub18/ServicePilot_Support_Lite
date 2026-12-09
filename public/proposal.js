(function () {
  const {
    assetTitle, buildProposal, coverageLabels, optionNames, requirements, severityLabels, supportTypes,
  } = globalThis.ServicePilotProposal;
  const { equipment } = globalThis.ServicePilotAdvisory.knowledge;
  const equipmentReference = globalThis.ServicePilotEquipmentReference;
  const { labels: intakeLabels, costs: intakeCosts, isProcessContextRow } = globalThis.ServicePilotIntake;
  const manualEntry = "Другое — ввести вручную";
  const termsHelp = {
    window: "Часы, в которые можно открыть обращение и получить реакцию. Для смешанного графика опишите часы по группам систем.",
    reaction: "P1 — критический инцидент. Время реакции показывает, когда поддержка начнёт обработку, и измеряется отдельно от выезда или восстановления.",
    arrival: "Срок прибытия инженера после согласованного момента отсчёта. Уточните адрес, часы доступности и допуск.",
    recovery: "RTO — допустимое время до восстановления работы бизнес-процесса. Например, отгрузка должна снова работать через 4 часа.",
    dataLoss: "RPO — сколько данных по времени допустимо потерять. Например, 1 час означает, что должны восстановиться данные не старше часа до сбоя.",
  };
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
    { name: "operations", label: "Внутренняя эксплуатация, ₽/мес.", hint: "Учтите работу инженера, его подмену и регулярные расходы на содержание запаса." },
    { name: "oneTime", label: "Внедрение и закупки, ₽ за период", hint: "Например, закупка первоначального запаса деталей." },
    { name: "repairs", label: "Ремонт, детали и выезды вне договора, ₽ за период", hint: "Включите разовые заявки и пополнение запаса. Проверьте, где эти расходы уже учтены." },
    { name: "downtimeHours", label: "Простой процесса, ч за период", hint: "Оцените часы, когда процесс теряет работоспособность. Одновременный простой зависимых систем считайте один раз." },
    { name: "downtimeSource", label: "Основание оценки простоя", hint: "Для текущей схемы подойдут данные инцидентов, для целевой — испытания, статистика или явно указанное допущение." },
  ];
  const tips = [
    "Для первого прохода достаточно указать одну систему и процесс, который от неё зависит.",
    "Отметьте разрывы и неизвестные условия. Цена имеет смысл только рядом с покрытием.",
    "При неизвестной цене простоя можно сравнить прямые расходы. Порог окупаемости появится после оценки потерь за час.",
    "Используйте вывод и матрицу для выбора сценария или запроса точного предложения у исполнителя.",
  ];
  const stageNames = ["Инфраструктура", "Условия поддержки", "Экономика", "Предложение"];
  const backLabels = ["Назад", "Назад к инфраструктуре", "Назад к условиям поддержки", "Назад к экономике"];
  let step = 0;
  let example = false;
  let dirty = false;
  let emptyProposal;
  let ownDraft = null;
  let intakeQuestions = [];
  let proposalText = "";
  let serviceDraft;
  let serviceController;
  let offerDiscussion;
  let offerReviewController;
  let wordMetadata;
  let wordSections = [];
  const maxOfferNotes = 12;
  const monitoringLabels = { required: "Нужен", optional: "Желателен", none: "Не нужен" };
  const serviceReview = form.querySelector("#service-proposal-review");
  const serviceStatus = form.querySelector("#service-proposal-status");
  const serviceDialog = document.querySelector("#service-proposal-dialog");
  const serviceReviewContent = serviceDialog.querySelector("#service-review-content");
  const resetButton = form.querySelector("#proposal-reset");
  const resetDialog = document.querySelector("#proposal-reset-dialog");
  const resetStatus = resetDialog.querySelector("#proposal-reset-status");
  const resetNote = resetDialog.querySelector("#proposal-reset-note");
  const resetConfirm = resetDialog.querySelector("#proposal-reset-confirm");
  const homeManual = document.querySelector("#home-manual-constructor");
  const homeManualNew = document.querySelector("#home-manual-new");
  const homeImport = document.querySelector("#home-import-existing");
  const homeImportNew = document.querySelector("#home-import-new");
  let resetForImport = false;
  let periodEdited = false;
  let intakeStarted = false;
  let equipmentListSequence = 0;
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

  function disclose(label, detail) {
    const details = element("details", "", "proposal-disclosure");
    const trigger = element("summary", label);
    trigger.title = detail;
    details.append(trigger, element("p", detail));
    return details;
  }

  function control(name, type, attributes = {}) {
    const input = element("input");
    Object.assign(input, { name, type, ...attributes });
    return input;
  }

  function readNumber(input) {
    return input.value === "" ? null : input.valueAsNumber;
  }

  const coverageHelp = {
    pending: "Соответствие пока не подтверждено. Условие неизвестно или требует подтверждения.",
    covered: "Есть подтверждение, что работы и сроки выполняют требование.",
    gap: "Известное условие не соответствует требованию.",
  };

  let coverageHelpId = 0;
  function statusControls(labels) {
    const layout = element("div", "", "proposal-fields");
    const note = element("small", "", "proposal-field-wide proposal-coverage-note");
    note.id = `coverage-status-note-${++coverageHelpId}`;
    note.hidden = true;
    const selects = optionNames.map((name) => {
      const select = element("select");
      select.setAttribute("aria-label", `${labels} · ${name}`);
      select.setAttribute("aria-describedby", `proposal-coverage-status-help ${note.id}`);
      for (const [value, label] of Object.entries(coverageLabels)) {
        const option = new Option(label, value);
        option.title = coverageHelp[value];
        select.add(option);
      }
      const showMeaning = () => {
        note.textContent = coverageHelp[select.value];
        note.hidden = false;
      };
      select.addEventListener("focus", showMeaning);
      select.addEventListener("change", showMeaning);
      layout.append(field(name, select));
      return select;
    });
    layout.append(note);
    return { layout, selects };
  }

  const monitoringCoverage = form.querySelector("#proposal-monitoring-coverage");
  const monitoringStatuses = statusControls("Обязательный мониторинг");
  monitoringCoverage.append(monitoringStatuses.layout);

  const comparisonFields = form.querySelector(".workspace-comparison");
  const variantFields = optionNames.map((name, index) => {
    const group = element("fieldset", "", "proposal-subcard");
    const type = element("select");
    type.name = `variantType${index}`;
    type.add(new Option("Выберите модель", ""));
    for (const [value, label] of Object.entries(supportTypes)) type.add(new Option(label, value));
    const title = control(`variantName${index}`, "text", { maxLength: 100, placeholder: name });
    const organization = element("textarea");
    Object.assign(organization, { name: `variantWork${index}`, rows: 2, maxLength: 500 });
    const source = control(`source${index}`, "text", { maxLength: 400 });
    group.append(
      element("legend", name),
      field("Модель поддержки", type, "Выберите, кто выполняет работы: внутренняя команда, команда с подрядчиком, поставщик по договору или внешний оператор."),
      field("Название варианта", title, "Например, «Договор 24/7 для склада». Это название появится в рекомендации."),
      field("Как организована поддержка", organization, "Укажите, кто отвечает за восстановление, где лежат запчасти и когда подключается подрядчик."),
      field("Источник условий и цены", source, "Укажите договор, смету или внутренний регламент. Отметьте допущения явно."),
    );
    form.querySelector("#proposal-sources").append(group);
    return { group, type, title, organization, source };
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
    const excluded = control(`${id}Excluded`, "checkbox");
    const excludedLabel = element("label", "", "proposal-check");
    excludedLabel.append(excluded, element("span", "Условие не требуется в этом сценарии"));
    group.append(element("legend", name), disclose(`Что означает «${name}»?`, termsHelp[id]), field(unit ? `Максимум, ${unit}` : "Требуемый режим", input), excludedLabel, statuses.layout);
    requirementsList.append(group);
    return { id, input, statuses, excluded };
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
    return { group, inputs };
  });

  function activeVariants() {
    return Number(form.elements.variantCount.value);
  }

  function variantName({ title, type }, index) {
    return title.value.trim() || supportTypes[type.value] || optionNames[index];
  }

  function readStatuses({ selects }, count) {
    return selects.slice(0, count).map((select) => select.value);
  }

  function updateStatusControls({ selects }, names, label) {
    selects.forEach((select, index) => {
      select.closest("label").hidden = index >= names.length;
      const name = names[index] || optionNames[index];
      select.setAttribute("aria-label", `${label} · ${name}`);
      select.closest("label").firstChild.textContent = name;
    });
  }

  function readAsset(asset, { statuses, workInput }, count = activeVariants()) {
    const values = Object.fromEntries(Array.from(asset.elements)
      .filter(({ name }) => name).map((input) => [input.name, input.value.trim()]));
    values.quantity = readNumber(asset.elements.quantity);
    values.statuses = readStatuses(statuses, count);
    values.work = workInput.value.trim();
    return values;
  }

  function hasAsset({ family, vendor, model, quantity, location, process, impact, severity, fallback, contract }) {
    return [family, vendor, model, quantity, location, process, impact].some(Boolean) ||
      [severity, fallback, contract].some((value) => value !== "unknown");
  }

  function readItems(count = activeVariants()) {
    return Array.from(rows, ([asset, row]) => readAsset(asset, row, count)).filter(hasAsset);
  }

  function readTargets(count = activeVariants()) {
    return Object.fromEntries(targetFields.map(({ id, input, statuses, excluded }) => [id, {
      excluded: excluded.checked,
      value: input.type === "number" ? readNumber(input) : input.value,
      statuses: readStatuses(statuses, count),
    }]));
  }

  function readProposal(count = activeVariants()) {
    return {
      items: readItems(count),
      targets: readTargets(count),
      sources: variantFields.slice(0, count).map(({ source }) => source.value.trim()),
      variants: variantFields.slice(0, count).map((variant, index) => ({
        name: variantName(variant, index),
        type: variant.type.value,
        organization: variant.organization.value.trim(),
      })),
      scopeNote: form.elements.scopeNote.value.trim(),
      monitoring: form.elements.monitoring.value,
      monitoringDetails: form.elements.monitoringDetails.value.trim(),
      monitoringStatuses: readStatuses(monitoringStatuses, count),
      customer: form.elements.customer.value.trim(),
      economy: {
        months: readNumber(form.elements.months),
        downtimeRate: readNumber(form.elements.downtimeRate),
        rateSource: form.elements.rateSource.value.trim(),
        downtimeScope: form.elements.downtimeScope.value.trim(),
        likeForLike: form.elements.likeForLike.checked,
        options: costOptions.slice(0, count).map(({ inputs }) => Object.fromEntries(Array.from(inputs, ([key, input]) =>
          [key, input.type === "number" ? readNumber(input) : input.value.trim()]))),
      },
    };
  }

  function attachEquipmentLists(asset) {
    const { family, vendor, model } = asset.elements;
    const vendors = asset.querySelector("[data-equipment-vendors]");
    const models = asset.querySelector("[data-equipment-models]");
    const number = ++equipmentListSequence;
    vendors.id = `proposal-vendors-${number}`;
    models.id = `proposal-models-${number}`;
    vendor.setAttribute("list", vendors.id);
    model.setAttribute("list", models.id);
    const hint = asset.querySelector("[data-equipment-hint]");
    hint.id = `proposal-equipment-hint-${number}`;
    for (const input of [vendor, model]) input.setAttribute("aria-describedby", hint.id);

    function refreshLists() {
      const group = equipmentReference[family.value] || {};
      const matchingVendor = Object.keys(group).find((name) =>
        name.toLowerCase() === vendor.value.trim().toLowerCase());
      const suggestedModels = matchingVendor ? group[matchingVendor] :
        vendor.value.trim() ? [] : [...new Set(Object.values(group).flat())];
      vendors.replaceChildren(...[...Object.keys(group), manualEntry].map((name) => new Option(name, name)));
      models.replaceChildren(...[...suggestedModels, manualEntry].map((name) => new Option(name, name)));
      hint.textContent = Object.keys(group).length
        ? "Начните вводить название или выберите подсказку. Своё значение можно ввести вручную."
        : "Подсказки появятся после выбора группы. Для другого оборудования введите название вручную.";
    }

    family.addEventListener("input", refreshLists);
    for (const input of [vendor, model]) {
      input.addEventListener("input", () => {
        if (input.value === manualEntry) input.value = "";
        if (input === vendor) refreshLists();
      });
    }
    refreshLists();
  }

  function removeAsset(asset) {
    rows.get(asset).review.remove();
    asset.remove();
    rows.delete(asset);
    if (!rows.size) addAsset();
  }

  function addAsset(values = {}, coverage = []) {
    const asset = document.querySelector("#proposal-asset-template").content.firstElementChild.cloneNode(true);
    const family = asset.elements.family;
    for (const { id, name } of equipment) family.add(new Option(name, id));
    for (const [key, value] of Object.entries(values)) {
      if (key !== "work") asset.elements[key].value = value ?? "";
    }
    attachEquipmentLists(asset);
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
      removeAsset(asset);
      dirty = true;
      updateOverview();
      if (adjacent) adjacent.querySelector("details").open = true;
      (adjacent?.elements.family || addAssetButton).focus();
    });
    assetList.append(asset);
    return asset;
  }

  function updateProposalActions(data, model) {
    const final = step === 3;
    const hasEquipment = data.items.some(({ family, model }) => family || model);
    const ready = hasEquipment && serviceDraft?.key === JSON.stringify(data);
    const totalsKnown = Boolean(model.costs.estimates?.every(({ total }) => total !== null));
    const advice = form.querySelector("#proposal-step-advice");
    const more = form.querySelector("#proposal-more-actions");
    form.querySelector("#proposal-progress").textContent = `Шаг ${step + 1} из 4 · ${stageNames[step]}`;
    resetButton.hidden = example;
    const active = consultationState(data).active;
    homeManual.textContent = example ? "Вернуться к своему расчёту" : active ? "Продолжить текущий расчёт" : "Открыть конструктор";
    homeImport.textContent = example ? "Импортировать в учебный пример" : active ? "Импортировать в текущий расчёт" : "Выбрать файл";
    homeManualNew.hidden = homeImportNew.hidden = example || !active;
    next.hidden = final && hasEquipment;
    next.disabled = step === 0 && !hasEquipment;
    back.hidden = step === 0;
    back.textContent = backLabels[step];
    advice.hidden = final;
    form.querySelector("#proposal-advice-hint").hidden = final;
    serviceReview.hidden = !final || !hasEquipment || ready;
    form.querySelector("#proposal-word").hidden = !final || !ready;
    form.querySelector("#proposal-print").hidden = !ready;
    form.querySelector("#proposal-discuss").hidden = !final || !ready;
    form.querySelector("#proposal-regenerate").hidden = !final || !ready;
    form.querySelector("#proposal-print-preview").hidden = ready;
    more.hidden = !final || !hasEquipment;
    if (more.hidden) more.open = false;

    const hints = [
      ["Перейти к условиям поддержки", hasEquipment
        ? "Можно продолжить. На следующем шаге укажите график, мониторинг, сроки реакции и восстановления."
        : "Сначала добавьте систему в рабочей области или выберите «Импорт спецификации» в блоке черновика."],
      ["Перейти к экономике", model.unspecified.length
        ? `Проверьте поле «${model.unspecified[0]}». Если данных пока нет, продолжите с открытым условием. Далее можно сравнить затраты.`
        : "Требования отмечены. На следующем шаге можно сравнить расходы и потери от простоя."],
      [totalsKnown ? "Посмотреть предварительный вывод" : "К предложению без полной оценки",
        totalsKnown ? "Покажем сравнение по введённым цифрам. Затем можно подготовить текст предложения с AI."
          : "Без полных затрат и прогноза простоя можно подготовить состав работ и SLA. Стоимость уточните позже."],
      ["Добавить оборудование", !hasEquipment ? "Для предложения нужна хотя бы одна система."
        : ready ? "Откройте предпросмотр Word, заполните реквизиты и выгрузите документ. PDF, TXT и правки доступны ниже."
          : serviceDraft ? "Исходные данные изменились. Проверьте текущий расчёт и подготовьте обновлённое предложение."
            : "Доступен предварительный расчёт. Проверьте исходные данные и подтвердите отправку в AI."],
    ];
    const [label, hint] = hints[step];
    next.textContent = label;
    next.title = hint;
    const hintNode = form.querySelector("#proposal-next-hint");
    if (hintNode.textContent !== hint) hintNode.textContent = hint;
    if (final) {
      form.querySelector("#proposal-output-heading").textContent = ready ? "Предложение готово" : "Предварительный вывод";
      form.querySelector("#proposal-output-description").textContent = ready
        ? "Состав работ и пояснение по SLA подготовлены по текущим данным конструктора."
        : "Ниже — расчёт, покрытие и открытые вопросы. Состав работ и пояснение по SLA можно подготовить даже без полной оценки стоимости.";
    }
    if (ready) steps[3].querySelector("small").textContent = "Предложение готово";
    if (!final || (!ready && !serviceController)) serviceStatus.hidden = true;
  }

  function updateOverview() {
    const names = variantFields.slice(0, activeVariants()).map(variantName);
    variantFields.forEach(({ group }, index) => {
      group.hidden = group.disabled = index >= names.length;
    });
    costOptions.forEach(({ group }, index) => {
      group.hidden = group.disabled = index >= names.length;
      group.querySelector("legend").textContent = names[index] || optionNames[index];
    });
    let count = 0;
    for (const [asset, row] of rows) {
      count++;
      asset.querySelector("legend").textContent = `Система ${count}`;
      asset.querySelector("[data-remove-asset]").setAttribute("aria-label", `Удалить систему ${count}`);
      const item = readAsset(asset, row);
      const cardTitle = asset.querySelector("summary");
      cardTitle.textContent = hasAsset(item) ? `${assetTitle(item)} · ${item.quantity ?? "количество уточняется"}${item.quantity ? " шт." : ""}` : "Поля системы";
      const group = equipment.find(({ id }) => id === item.family);
      asset.querySelector("[data-family-hint]").textContent = group?.check ||
        "Выберите группу, чтобы увидеть вопросы по этому оборудованию.";
      row.review.hidden = !hasAsset(item);
      row.reviewTitle.textContent = `Система ${count} · ${assetTitle(item)}`;
      row.reviewHint.textContent = group?.advice || "Укажите тип на первом шаге, чтобы получить подсказку по работам.";
      updateStatusControls(row.statuses, names, `Система ${count}`);
    }
    const items = readItems();
    if (items.length) intakeStarted = true;
    updateProposalTransferAction();
    form.querySelector("#proposal-no-coverage").hidden = items.length > 0;
    const targets = readTargets();
    const monitoringRequired = form.elements.monitoring.value === "required";
    monitoringCoverage.hidden = !monitoringRequired;
    updateStatusControls(monitoringStatuses, names, "Обязательный мониторинг");
    for (const { id, input, statuses } of targetFields) {
      const { value, excluded } = targets[id];
      input.disabled = excluded;
      updateStatusControls(statuses, names, input.closest("fieldset").querySelector("legend").textContent);
      statuses.layout.hidden = excluded || value === null || value === "";
    }
    const overview = form.querySelectorAll("#proposal-overview dd");
    overview[0].textContent = items.length;
    overview[1].textContent = items.filter(({ severity }) => severity === "stop").length;
    overview[2].textContent = Object.values(targets).filter(({ value, excluded }) => !excluded && value !== null && value !== "").length + Number(monitoringRequired);
    form.querySelector("#proposal-mode").textContent = example ? "Учебный пример · условные данные" : "Свой сценарий";
    form.querySelector("#proposal-example-bar").hidden = !example;
    const questions = form.querySelector("#proposal-intake-questions");
    questions.hidden = !intakeQuestions.length;
    questions.querySelector("ul").replaceChildren(...intakeQuestions.map((question) => element("li", question)));
    form.querySelector("#proposal-tip").textContent = tips[step];
    const draft = readProposal();
    const model = buildProposal(draft);
    const estimates = model.costs.estimates || [];
    const marks = [
      items.length ? `${items.length} в списке` : "Добавьте систему",
      model.coverage.every((value) => value !== "pending") ? "Есть оценка SLA" : "Требует сверки",
      model.comparable && estimates.length && estimates.every(({ total }) => total !== null)
        ? "Расчёт готов" : "Нужны данные",
      items.length ? "Доступен черновик" : "Пока пусто",
    ];
    steps.forEach((button, index) => {
      button.querySelector("small").textContent = marks[index];
    });
    updateProposalActions(draft, model);
  }

  function section(title, parent = report) {
    const card = element("section", "", "proposal-block");
    card.append(element("h4", title));
    parent.append(card);
    return card;
  }

  function labelledReason(label, value) {
    const paragraph = element("p");
    paragraph.append(element("b", label), ` — ${value}`);
    return paragraph;
  }

  function status(value) {
    const item = element("span", coverageLabels[value], "proposal-status");
    item.dataset.status = value;
    return item;
  }

  function table(heading, rows, wrapWide = true) {
    const node = element("table");
    if (heading.length > 3) node.className = "proposal-wide-table";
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
    if (!wrapWide || heading.length <= 3) return node;
    const scroll = element("div", "", "proposal-table-scroll");
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", `Сравнение вариантов · ${heading[0]}`);
    scroll.append(node);
    return scroll;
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

  function formatCostField(name, value) {
    if (name === "downtimeSource") return value || "Требует уточнения";
    return name === "downtimeHours" ? hours(value) : rubles(value);
  }

  function compareAmount(value, reference) {
    const difference = value - reference;
    return difference === 0 ? "столько же" : `на ${rubles(Math.abs(difference))} ${difference > 0 ? "выше" : "ниже"}`;
  }

  function renderMetrics({ estimates, breakEvenHours, improvement }, comparable) {
    const metrics = element("div", "", "proposal-metrics");
    const directDelta = estimates[1].direct - estimates[0].direct;
    const metricsData = [
      [rubles(Math.abs(directDelta)), directDelta > 0 ? "Доплата за целевую поддержку" :
        directDelta < 0 ? "Снижение прямых затрат в целевой схеме" : "Разница прямых затрат"],
      [breakEvenHours === null && directDelta === 0 ? "Не нужен" : hours(breakEvenHours), "Порог окупаемости"],
      [rubles(improvement === null ? null : Math.abs(improvement)), comparable
        ? "Разница итоговых затрат" : "Предварительная разница"],
    ];
    for (const [value, label] of metricsData) {
      const metric = element("div", "", "proposal-metric");
      metric.append(element("b", value), element("span", label));
      metrics.append(metric);
    }
    return metrics;
  }

  function renderCosts(data, costs, names, parent = report) {
    const { months, downtimeRate, options, likeForLike, rateSource, downtimeScope } = data.economy;
    const card = section(months == null ? "Период оценки требует уточнения" : `Экономика за ${months} мес.`, parent);
    const labels = ["Показатель", ...names];
    card.append(element("p", `Объём оценки простоя: ${downtimeScope || "требует уточнения"}.`));
    if (costs.error) card.append(element("p", costs.error, "proposal-sample-mark"));
    const assumptions = costFields.map(({ name, label }) =>
      [label, ...options.map((option) => formatCostField(name, option[name]))]);
    if (costs.estimates) {
      const { estimates, breakEvenHours, higherCost } = costs;
      card.append(table(labels, [
        ["Прямые затраты", ...estimates.map(({ direct }) => rubles(direct))],
        ["Оценка потерь от простоя", ...estimates.map(({ downtime }) => rubles(downtime))],
        ["Итого с простоем", ...estimates.map(({ total }) => rubles(total))],
      ]));
      if (breakEvenHours != null) {
        card.append(element("p", `Для окупаемости варианта «${names[higherCost]}» нужно сократить простой примерно на ${hours(breakEvenHours).toLowerCase()} за этот период.`));
      } else if (higherCost != null && downtimeRate === 0) {
        card.append(element("p", "При нулевой оценке потерь сокращение простоя не окупит доплату."));
      }
      if (options.length === 2 && options.every(({ downtimeHours }) => downtimeHours !== null)) {
        const reduction = options[0].downtimeHours - options[1].downtimeHours;
        const change = reduction > 0 ? `сокращение на ${hours(reduction)}` : reduction < 0 ? `рост на ${hours(-reduction)}` : "одинаковая длительность";
        card.append(element("p", `Изменение простоя в целевой схеме по допущениям: ${change}.`));
        if (breakEvenHours != null) {
          const higher = options[higherCost].downtimeHours;
          const lower = options[1 - higherCost].downtimeHours;
          const buffer = lower - higher - breakEvenHours;
          const relation = buffer >= 0 ? "выше" : "ниже";
          card.append(element("p", `Предполагаемое сокращение простоя у более дорогого варианта ${relation} порога на ${hours(Math.abs(buffer)).toLowerCase()}.`));
        }
      }
    } else {
      card.append(element("p", "Для полного сравнения укажите прямые расходы по каждому варианту. Введите 0 там, где затрат нет."));
    }
    card.append(element("p", `Потери за час: ${rubles(downtimeRate)}. Основание: ${rateSource || "требует уточнения"}.`),
      element("p", likeForLike ? "Сопоставимость объёма, периода и учёта НДС отмечена пользователем." : "Сопоставимость вариантов пока не подтверждена."),
      table(labels, assumptions),
      element("p", "Прямые затраты = (договоры + эксплуатация) × месяцы + закупки и внедрение + расходы вне договора. Потери = часы простоя × потери за час. Прогноз зависит от введённых оценок."));
  }

  function comparedCosts(data, model, option) {
    const { variants, costs } = model;
    const baseline = data.variants.findIndex(({ type }) => type === "baseline");
    const compared = option ?? (variants.length === 2 ? (baseline === 1 ? 0 : 1) : undefined);
    const reference = baseline >= 0 && baseline !== compared ? baseline
      : model.decision.benchmark ?? (variants.length === 2 && compared !== undefined ? 1 - compared : undefined);
    const selected = costs.estimates?.[compared];
    const alternative = costs.estimates?.[reference];
    if (!selected || !alternative || compared === reference) return null;
    return { selected, alternative, name: variants[compared].name, other: variants[reference].name };
  }

  function optionForModel(data, draft) {
    const matches = data.variants.flatMap(({ type }, index) => draft?.supportModel && type === draft.supportModel ? [index] : []);
    return matches.length === 1 ? matches[0] : undefined;
  }

  function renderBusinessCase(data, model, option) {
    const { variants, comparable, costs } = model;
    const baseline = data.variants.findIndex(({ type }) => type === "baseline");
    const caseBlock = section("Стоимость поддержки и потери от простоя", summary);
    const details = data.economy.options[option];
    const estimate = costs.estimates?.[option];
    if (details) {
      caseBlock.append(labelledReason("Вариант", variants[option].name));
      caseBlock.append(labelledReason("Договоры и подписки", details.contract === null
        ? "Требуется цена поставщика или внутренняя смета."
        : `${rubles(details.contract)}/мес. по введённым данным. Источник — ${data.sources[option] || "уточняется"}.`));
      if (estimate) caseBlock.append(labelledReason("Все прямые расходы", `${rubles(estimate.direct)} за ${data.economy.months} мес.`));
    } else {
      const prices = data.economy.options.flatMap(({ contract }, index) => contract === null ? [] : [
        `${variants[index].name} — ${rubles(contract)}/мес. за договоры и подписки, источник: ${data.sources[index] || "уточняется"}.`,
      ]);
      if (prices.length) caseBlock.append(list(prices));
      else caseBlock.append(labelledReason("Оценка поддержки", "Для расчёта стоимости нужны цены поставщиков или внутренние сметы. Добавьте их на шаге «Экономика»."));

    }
    if (!data.economy.options.some(({ contract }) => contract !== null)) {
      const rateCard = element("details", "", "proposal-disclosure");
      rateCard.append(element("summary", "Показать ориентиры учебного каталога"),
        list(globalThis.ServicePilotCatalog.packages.map(({ name, price }) => `${name} — ${price}`)),
        element("p", "Цены относятся к стандартным пакетам. Стоимость выбранных работ и условия для конкретного оборудования уточняются отдельно."));
      caseBlock.append(rateCard);
    }
    const without = data.economy.options[baseline];
    if (without?.downtimeHours != null && data.economy.downtimeRate !== null) {
      const rate = data.economy.downtimeRate;
      const loss = Math.round(without.downtimeHours * rate);
      if (Number.isFinite(loss) && loss <= Number.MAX_SAFE_INTEGER) {
        caseBlock.append(labelledReason("Потери при простое без требуемого SLA",
          `${hours(without.downtimeHours)} × ${rubles(rate)}/ч = ${rubles(loss)} за ${data.economy.months} мес. Это прогноз по введённой оценке.`));
      }
    } else if (baseline < 0) {
      caseBlock.append(element("p", "Для оценки простоя без нужного SLA задайте такой вариант в условиях поддержки и внесите прогноз его простоя."));
    } else {
      caseBlock.append(element("p", "Для оценки потерь без требуемого SLA нужны часы простоя и стоимость часа."));
    }
    const pair = comparedCosts(data, model, option);
    if (!pair) return;
    const { selected, alternative, name, other } = pair;
    const comparison = element("div", "", "proposal-stack");
    const explain = (field) =>
      `Для «${name}» — ${rubles(selected[field])}, для «${other}» — ${rubles(alternative[field])}. У «${name}» ${compareAmount(selected[field], alternative[field])}.`;
    comparison.append(
      element("h4", comparable ? "Экономическое обоснование" : "Предварительное сравнение"),
      element("p", `Сравнение за ${data.economy.months} мес. по введённым данным.`),
      labelledReason("Прямые расходы", explain("direct")),
    );
    if (selected.total === null || alternative.total === null) {
      comparison.append(element("p", "Для сравнения итоговых затрат заполните стоимость часа и прогноз простоя по обоим вариантам."));
    } else {
      comparison.append(
        labelledReason("Потери от простоя", explain("downtime")),
        labelledReason("Итого с учётом простоя", explain("total")),
      );
    }
    caseBlock.append(comparison);
  }

  function renderServiceDraft(result) {
    const model = result.supportModel && supportTypes[result.supportModel];
    const block = element("div", "", "workspace-ai-result");
    block.append(element("h4", model ? `Проект от AI · ${model}` : "Проект сервисного предложения от AI"));
    if (result.included.length) block.append(element("strong", "Что включить в поддержку"), list(result.included));
    if (result.slaReason) block.append(labelledReason("Почему нужен такой SLA", result.slaReason));
    if (result.questions.length) block.append(element("strong", "Что подтвердить перед запросом цены"), list(result.questions));
    summary.append(block);
  }

  function renderReport() {
    proposalText = "";
    form.querySelector("#proposal-document-status").hidden = true;
    const data = readProposal();
    const model = buildProposal(data);
    const { assets, targets, coverage, costs, decision, variants, comparable, unspecified, excluded } = model;
    const currentDraft = serviceDraft?.key === JSON.stringify(data) ? serviceDraft.result : null;
    updateProposalActions(data, model);
    const names = variants.map(({ name }) => name);
    summary.replaceChildren();
    report.replaceChildren();
    exportTools.hidden = !assets.length;
    if (!assets.length) {
      summary.append(element("p", "Добавьте хотя бы одну систему на первом шаге. Затем в предложении появятся рекомендации по работам и список вопросов к исполнителю.", "proposal-verdict"));
      return;
    }
    const heading = currentDraft ? "Сервисное предложение" : "Предварительный вывод";
    summary.append(element("h3", data.customer ? `${heading} · ${data.customer}` : heading));
    if (example) summary.append(element("p", "Учебный пример. Инфраструктура, цены, покрытие и простой условны.", "proposal-sample-mark"));
    const verdict = element("div", "", "proposal-verdict");
    verdict.dataset.tone = decision.tone;
    verdict.append(element("h4", decision.title));
    const option = decision.choice ?? decision.candidate;
    if (option !== undefined) {
      const { organization, type } = variants[option];
      if (type && type !== names[option]) verdict.append(labelledReason("Модель", type));
      if (organization) verdict.append(element("p", organization));
      const chosen = costs.estimates[option];
      const benchmark = costs.estimates[decision.benchmark];
      const delta = benchmark.total - chosen.total;
      const comparison = delta === 0 ? "Итоговые затраты равны." :
        `На ${rubles(Math.abs(delta))} ${delta > 0 ? "дешевле" : "дороже"} варианта «${names[decision.benchmark]}».`;
      verdict.append(labelledReason("Экономика", `${rubles(chosen.total)} с учётом простоя за ${data.economy.months} мес. ${comparison} Прямые затраты ${compareAmount(chosen.direct, benchmark.direct)}, потери от простоя ${compareAmount(chosen.downtime, benchmark.downtime)}.`));
      const met = targets.filter(({ statuses }) => statuses[option] === "covered")
        .map(({ name, value }) => `${name.toLowerCase()} ${value}`);
      const qualification = decision.choice === undefined ? "По введённым данным подтверждены" : "Подтверждены покрытие и условия";
      verdict.append(labelledReason("SLA", met.length ? `${qualification}: ${met.join(", ")}.` : "Условия поддержки требуют подтверждения."));
      for (const caveat of decision.caveats || []) {
        const gaps = [...assets.filter(({ statuses }) => statuses[caveat.index] === "gap").map(({ title }) => title),
          ...targets.filter(({ statuses }) => statuses[caveat.index] === "gap").map(({ name }) => name)];
        const reason = caveat.status === "gap"
          ? (gaps.length ? `разрыв по обязательным условиям: ${gaps.join(", ")}` : "вариант задан без требуемого SLA")
          : "условия требуют подтверждения";
        const saving = chosen.total - costs.estimates[caveat.index].total;
        verdict.append(labelledReason(`«${caveat.name}»`, `затраты ниже на ${rubles(saving)}. ${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`));
      }
    } else {
      const confirmedTotals = costs.estimates?.every(({ total }) => total !== null);
      const note = !confirmedTotals ? "Для итогового сравнения нужны прямые затраты и оценка потерь от простоя по каждому варианту."
        : comparable ? "Расчёт затрат доступен ниже. Выбор зависит от устранения разрывов по SLA."
          : "Итоговая разница предварительная. Проверьте сопоставимость и источники.";
      verdict.append(labelledReason("Экономика", note));
    }
    verdict.append(labelledReason("Следующий шаг", decision.next));
    const processes = [...new Set(assets.filter(({ item }) => item.severity === "stop")
      .map(({ item }) => item.process).filter(Boolean))];
    if (processes.length) verdict.append(element("p", `Под риском: ${processes.join(", ")}.`));
    const check = decision.candidate ?? (decision.choice === undefined ? 1 : undefined);
    if (check !== undefined) {
      const open = [
        ...assets.filter(({ statuses }) => statuses[check] !== "covered").map(({ title }) => title),
        ...targets.filter(({ statuses }) => statuses[check] !== "covered").map(({ name }) => name),
        ...unspecified,
        ...(!variants[check].type ? ["модель поддержки"] : []),
      ];
      if (open.length) {
        const points = open.length > 6 ? `${open.slice(0, 6).join(", ")} и ещё ${open.length - 6}` : open.join(", ");
        verdict.append(labelledReason("Уточнить", points));
      }
    }
    summary.append(verdict);
    if (currentDraft) renderServiceDraft(currentDraft);
    if (costs.estimates?.length === 2) summary.append(renderMetrics(costs, comparable));
    renderBusinessCase(data, model, option ?? optionForModel(data, currentDraft));
    const matrix = section("Покрытие и обязательные условия");
    matrix.append(table(["Система или требование", ...names], [
      ["Общая оценка", ...coverage.map(status)],
      ...assets.map(({ title, statuses, zone }, index) => [`${index + 1}. ${title} · ${zone}`, ...statuses.map(status)]),
      ...targets.map(({ name, value, statuses }) => [`${name} · ${value}`, ...statuses.map(status)]),
      ...unspecified.map((name) => [name, ...names.map(() => "Нужно уточнить")]),
      ...excluded.map((name) => [name, ...names.map(() => "Не требуется")]),
    ]));
    if (!targets.length) matrix.append(element("p", "Обязательные требования к критичному контуру пока не заданы."));
    if (names.length > 2) matrix.append(element("p", "На узком экране таблицу можно прокручивать по горизонтали.", "proposal-help proposal-scroll-hint"));
    variants.forEach(({ name, type, organization }, index) => {
      if (type && type !== name) matrix.append(labelledReason(name, type));
      if (organization) matrix.append(labelledReason(name, organization));
      matrix.append(labelledReason(`Источник · ${name}`, data.sources[index] || "Требует уточнения"));
    });
    if (data.scopeNote) matrix.append(element("p", data.scopeNote));
    renderCosts(data, costs, names);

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
    if (intakeQuestions.length) section("Что нужно уточнить после переноса").append(list(intakeQuestions));
    if (offerDiscussion?.key === offerKey(data)) {
      const notes = offerDiscussion.turns.filter(({ included }) => included);
      if (notes.length) {
        const card = section("Примечания к предложению");
        for (const { question, reply } of notes) {
          const note = element("div", "", "offer-discussion-answer proposal-block");
          note.append(element("strong", question), element("p", reply, "offer-note-text"));
          card.append(note);
        }
      }
    }
    proposalText = [summary.innerText, report.innerText].join("\n\n");
    const actions = createCopyActions(proposalText, {
      buttonLabel: "Скопировать текст",
      fieldLabel: "Текст предложения для ручного копирования",
      successMessage: "Текст предложения скопирован.",
      fallbackMessage: "Текст выделен. Скопируйте его из поля.",
    });
    form.querySelector("#proposal-copy").replaceChildren(actions);
  }

  function validateFields(scope) {
    const invalid = scope.querySelector("input:invalid, select:invalid, textarea:invalid");
    if (!invalid) return true;
    const invalidStep = Number(invalid.closest("[data-panel]").dataset.panel);
    showStep(invalidStep, { validate: false, focus: false });
    for (let details = invalid.closest("details"); details; details = details.parentElement.closest("details")) details.open = true;
    invalid.reportValidity();
    return false;
  }

  function showStep(index, { validate = true, focus = true } = {}) {
    if (focus) globalThis.ServicePilotWorkspace?.show("proposal");
    if (validate && index > step && !validateFields(panels[step])) return;
    step = index;
    panels.forEach((panel, panelIndex) => { panel.hidden = index !== panelIndex; });
    steps.forEach((button, buttonIndex) => {
      if (index === buttonIndex) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    form.querySelector("#proposal-advice-status").hidden = true;
    updateOverview();
    if (index === 3) renderReport();
    if (focus) {
      panels[index].querySelector("h2").focus({ preventScroll: true });
      form.scrollIntoView({ block: "start" });
    }
  }

  function reset() {
    offerReviewController?.abort();
    offerDiscussion = undefined;
    wordMetadata = undefined;
    serviceController?.abort();
    serviceDraft = undefined;
    serviceStatus.hidden = true;
    form.reset();
    comparisonFields.open = false;
    form.querySelector("#proposal-file-status").hidden = true;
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
    intakeQuestions = [];
    periodEdited = false;
    intakeStarted = false;
    emptyProposal = JSON.stringify(readProposal());
  }

  function setExampleCosts(values) {
    values.forEach((option, index) => {
      for (const [key, input] of costOptions[index].inputs) input.value = option[key] ?? "";
    });
  }

  function beginExample() {
    if (example && dirty && !window.confirm("Загрузить учебный пример? Изменения в текущем примере будут сброшены.")) {
      return false;
    }
    if (!example) {
      ownDraft = { ...captureDraft(optionNames.length), activeCount: activeVariants(), dirty, serviceDraft, offerDiscussion };
    }
    reset();
    example = true;
    periodEdited = true;
    return true;
  }

  function exitExample() {
    if (!example) return;
    if (dirty && !window.confirm("Выйти из примера? Изменения в учебном примере будут сброшены.")) return;
    const saved = ownDraft;
    ownDraft = null;
    if (saved) {
      restoreDraft(saved);
      serviceDraft = saved.serviceDraft;
      offerDiscussion = saved.offerDiscussion;
      if ((serviceDraft || offerDiscussion) && step === 3) renderReport();
      dirty = saved.dirty;
    } else {
      reset();
      showStep(0);
    }
  }

  function loadExample() {
    if (!beginExample()) return;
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
    variantFields[0].type.value = "baseline";
    variantFields[0].title.value = "Текущая схема без требуемого SLA";
    variantFields[0].source.value = "Условный действующий договор и журнал инцидентов за 12 месяцев.";
    variantFields[1].type.value = "contract";
    variantFields[1].title.value = optionNames[1];
    variantFields[1].source.value = "Условная предварительная смета. Покрытие СХД, прибытие и восстановление ожидают подтверждения.";
    form.elements.monitoring.value = "required";
    form.elements.monitoringDetails.value = "Серверы отгрузки и СХД круглосуточно.";
    monitoringStatuses.selects[0].value = "gap";
    const costValues = [
      { contract: 60000, operations: 30000, oneTime: 0, repairs: 120000, downtimeHours: 30, downtimeSource: "Учебный журнал: 30 ч простоя отгрузки за 12 месяцев." },
      { contract: 80000, operations: 35000, oneTime: 60000, repairs: 50000, downtimeHours: 8, downtimeSource: "Допущение после внедрения резерва. Проверить пробным переключением." },
    ];
    setExampleCosts(costValues);
    showStep(3);
  }

  function loadMixedExample() {
    if (!beginExample()) return;
    form.elements.variantCount.value = "4";
    form.elements.customer.value = "Склад с дневной отгрузкой";
    form.elements.scopeNote.value = "Покрытие и суммы заданы для учебного сравнения. Отгрузка работает в рабочее время. Для гибрида предусмотрены подмена инженера и договорённость с подрядчиком о разовых выездах.";
    form.elements.downtimeRate.value = 15000;
    form.elements.downtimeScope.value = "Комплектация и отгрузка заказов";
    form.elements.rateSource.value = "Учебная оценка: потерянная маржа и срочная переработка заказов.";
    form.elements.likeForLike.checked = true;

    assetList.replaceChildren();
    coverageList.replaceChildren();
    rows.clear();
    const values = {
      family: "compute", vendor: "HPE", model: "ProLiant DL360", quantity: 2, location: "Основной склад",
      process: "Отгрузка заказов", severity: "stop", impact: "При отказе теряется доступ к заданиям на комплектацию.",
      fallback: "tested", contract: "ending",
    };
    values.work = "Диагностика, восстановление приложения и замена дисков и блоков питания. Подмена оборудования проверена.";
    addAsset(values, ["covered", "covered", "covered", "covered"]);
    const definitions = [
      { type: "contract", title: "Контракт на поддержку склада",
        organization: "Подрядчик принимает заявки, выезжает и поставляет запасные части. Внутренний ИТ-специалист ведёт эскалацию.",
        source: "Условная смета и перечень обязательств поставщика.", contract: 85000, operations: 10000, oneTime: 0, repairs: 60000,
        downtimeHours: 8, downtimeSource: "Учебная оценка по истории ремонтов по контракту." },
      { type: "hybrid", title: "Свой инженер, запас деталей и разовые заявки",
        organization: "Инженер склада устраняет типовые отказы и берёт детали из своего запаса. Сложные случаи передаются внешнему специалисту по разовым заявкам.",
        source: "Условный регламент, бюджет запаса и подтверждение сроков внешней эскалации.", contract: 0, operations: 50000, oneTime: 250000, repairs: 50000,
        downtimeHours: 14, downtimeSource: "Учебная оценка по пробному восстановлению и срокам внешней эскалации." },
      { type: "internal", title: "Поддержка своими силами",
        organization: "Внутренний инженер выполняет диагностику и ремонт. При сложном отказе нет внешнего специалиста для эскалации.",
        source: "Учебный бюджет команды и журнал дежурств.", contract: 0, operations: 45000, oneTime: 150000, repairs: 50000,
        downtimeHours: 22, downtimeSource: "Учебная оценка с ожиданием узкопрофильного специалиста." },
      { type: "outsourcing", title: "Полный аутсорсинг ИТ-поддержки",
        organization: "Подрядчик ведёт мониторинг, принимает заявки, поставляет детали, восстанавливает сервис и готовит отчётность.",
        source: "Условная смета и регламент передачи ответственности.", contract: 100000, operations: 10000, oneTime: 35000, repairs: 0,
        downtimeHours: 6, downtimeSource: "Учебная оценка, предложенная внешней командой." },
    ];
    variantFields.forEach(({ type, title, organization, source }, index) => {
      const record = definitions[index];
      type.value = record.type;
      title.value = record.title;
      organization.value = record.organization;
      source.value = record.source;
    });
    const thresholds = ["Рабочие часы", 60, 8, 8, 4];
    targetFields.forEach(({ id, input, statuses }, index) => {
      input.value = thresholds[index];
      statuses.selects.forEach((select, option) => {
        select.value = id === "recovery" && option === 2 ? "gap" : "covered";
      });
    });
    setExampleCosts(definitions);
    showStep(3);
  }

  const fileInput = form.querySelector("#proposal-draft-file");
  const fileStatus = form.querySelector("#proposal-file-status");
  const draftFormat = "servicepilot-proposal";
  const assetFields = {
    family: 80, vendor: 100, model: 160, location: 160, process: 200, impact: 600,
    severity: 30, fallback: 30, contract: 30, work: 600,
  };

  function showFileStatus(message, invalid = false) {
    fileStatus.hidden = false;
    fileStatus.dataset.invalid = String(invalid);
    fileStatus.textContent = message;
  }

  function isDraftFile(file) {
    const text = (value, limit) => typeof value === "string" && value.length <= limit;
    const number = (value) => value === null ||
      (Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER);
    if (file?.format !== draftFormat || file.version !== 1 || typeof file.example !== "boolean" ||
        !Number.isInteger(file.step) || file.step < 0 || file.step >= steps.length) return false;
    if (file.periodEdited !== undefined && typeof file.periodEdited !== "boolean") return false;
    if (file.intakeStarted !== undefined && typeof file.intakeStarted !== "boolean") return false;
    if (file.questions !== undefined && (!Array.isArray(file.questions) || file.questions.length > 20 ||
        file.questions.some((question) => !text(question, 300)))) return false;
    if (file.offerNotes !== undefined && (!Array.isArray(file.offerNotes) || file.offerNotes.length > maxOfferNotes ||
        file.offerNotes.some((note) => !note || !text(note.question, 1600) || !text(note.reply, 5000)))) return false;
    if (file.wordMetadata !== undefined && (!file.wordMetadata ||
        !wordFields.every((name) => text(file.wordMetadata[name], name === "date" ? 10 : 160)))) return false;
    const data = file.data;
    const count = data?.variants?.length;
    if (!Array.isArray(data?.variants) || count < 2 || count > 4 || data.variants.some((variant) => !variant ||
        !text(variant.name, 100) || !text(variant.organization, 500) || !text(variant.type, 30) ||
        (variant.type !== "" && !Object.hasOwn(supportTypes, variant.type)))) return false;
    const validStatuses = (statuses) => Array.isArray(statuses) && statuses.length === count &&
      statuses.every((status) => Object.hasOwn(coverageLabels, status));
    if (!Array.isArray(data.sources) || data.sources.length !== count ||
        data.sources.some((source) => !text(source, 400)) || !text(data.customer, 160) || !text(data.scopeNote, 1200)) return false;
    if (data.monitoring && !Object.hasOwn(monitoringLabels, data.monitoring)) return false;
    if (data.monitoringDetails !== undefined && !text(data.monitoringDetails, 400)) return false;
    if (data.monitoringStatuses !== undefined && !validStatuses(data.monitoringStatuses)) return false;
    if (!Array.isArray(data.items) || data.items.length > 500 || data.items.some((item) => !item ||
        !Object.entries(assetFields).every(([key, limit]) => text(item[key], limit)) ||
        (item.family && !equipment.some(({ id }) => id === item.family)) ||
        !Object.hasOwn(severityLabels, item.severity) || !Object.hasOwn(fallbackLabels, item.fallback) ||
        !Object.hasOwn(contractLabels, item.contract) || !number(item.quantity) || !validStatuses(item.statuses))) return false;
    if (!requirements.every(({ id, choices }) => {
      const target = data.targets?.[id];
      return target && typeof target.excluded === "boolean" && validStatuses(target.statuses) &&
        (choices ? target.value === "" || choices.includes(target.value) : number(target.value));
    })) return false;
    const { economy } = data;
    return economy && number(economy.months) && number(economy.downtimeRate) &&
      text(economy.rateSource, 400) && text(economy.downtimeScope, 200) && typeof economy.likeForLike === "boolean" &&
      Array.isArray(economy.options) && economy.options.length === count && economy.options.every((option) => option &&
        costFields.every(({ name }) => name === "downtimeSource" ? text(option[name], 400) : number(option[name])));
  }

  function captureDraft(count = activeVariants()) {
    const data = readProposal(count);
    data.variants.forEach((variant, index) => {
      variant.name = variantFields[index].title.value.trim();
    });
    data.items = Array.from(rows, ([asset, row]) => readAsset(asset, row, count));
    const offerNotes = offerDiscussion?.key === offerKey(readProposal())
      ? offerDiscussion.turns.filter(({ included }) => included).map(({ question, reply }) => ({ question, reply }))
      : [];
    return { format: draftFormat, version: 1, step, example, data, periodEdited, intakeStarted, questions: [...intakeQuestions], offerNotes, wordMetadata };
  }

  function downloadFile(name, blob) {
    const url = URL.createObjectURL(blob);
    const anchor = element("a");
    anchor.href = url;
    anchor.download = name;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function saveProposalDocument() {
    if (!proposalText) return;
    const status = form.querySelector("#proposal-document-status");
    const filename = "ServicePilot-Offer.txt";
    const blob = new Blob([proposalText], { type: "text/plain;charset=utf-8" });
    status.hidden = true;
    try {
      if (typeof window.showSaveFilePicker === "function") {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "Текст предложения", accept: { "text/plain": [".txt"] } }],
        });
        const writer = await handle.createWritable();
        await writer.write(blob);
        await writer.close();
        status.textContent = "Предложение сохранено в выбранную папку.";
      } else {
        downloadFile(filename, blob);
        status.textContent = "Скачивание предложения началось. Проверьте папку загрузок браузера.";
      }
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.name === "SecurityError" || error.name === "NotSupportedError") {
        downloadFile(filename, blob);
        status.textContent = "Скачивание предложения началось. Проверьте папку загрузок браузера.";
      } else {
        status.textContent = "Не удалось записать файл. Проверьте выбранную папку или сохраните PDF.";
      }
    }
    status.hidden = false;
  }

  function saveDraft(showStatus = showFileStatus) {
    const file = captureDraft();
    if (!isDraftFile(file)) {
      showStatus("Проверьте значения полей перед сохранением черновика.", true);
      return;
    }
    downloadFile("ServicePilot-draft.json", new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    dirty = false;
    showStatus("Скачивание черновика началось. Откройте сохранённый файл, чтобы продолжить работу.");
  }

  async function openDraft() {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    let saved;
    try {
      if (file.size > 2 * 1024 * 1024) throw new RangeError();
      saved = JSON.parse((await file.text()).trim());
      if (!isDraftFile(saved)) throw new TypeError();
    } catch {
      showFileStatus("Файл не распознан. Выберите JSON, сохранённый из конструктора ServicePilot.", true);
      return;
    }
    if (saved.example && !example) {
      ownDraft = { ...captureDraft(optionNames.length), activeCount: activeVariants(), dirty, serviceDraft, offerDiscussion };
    } else if (dirty || (!saved.example && ownDraft?.dirty)) {
      if (!window.confirm("Заменить текущий черновик содержимым файла?")) return;
    }
    if (!saved.example) ownDraft = null;
    restoreDraft(saved, saved.data.variants.length);
    showFileStatus("Черновик открыт. Вы на том же шаге, на котором сохранили файл.");
  }

  function restoreDraft(saved, count = saved.activeCount) {
    reset();
    const { data } = saved;
    wordMetadata = saved.wordMetadata;
    example = saved.example;
    intakeQuestions = saved.questions ?? [];
    periodEdited = saved.periodEdited ?? (data.economy.months !== null);
    intakeStarted = saved.intakeStarted ?? false;
    const entries = {
      customer: data.customer, scopeNote: data.scopeNote, variantCount: count,
      monitoring: data.monitoring, monitoringDetails: data.monitoringDetails,
      months: data.economy.months, downtimeRate: data.economy.downtimeRate,
      rateSource: data.economy.rateSource, downtimeScope: data.economy.downtimeScope,
    };
    for (const [key, value] of Object.entries(entries)) form.elements[key].value = value ?? "";
    form.elements.likeForLike.checked = data.economy.likeForLike;
    monitoringStatuses.selects.forEach((select, index) => {
      select.value = data.monitoringStatuses?.[index] ?? "pending";
    });
    comparisonFields.open = data.variants.some(({ name, type }) => name || type);
    data.variants.forEach(({ name, type, organization }, index) => {
      const fields = variantFields[index];
      fields.title.value = name;
      fields.type.value = type;
      fields.organization.value = organization;
      fields.source.value = data.sources[index];
    });
    if (data.items.length) {
      assetList.replaceChildren();
      coverageList.replaceChildren();
      rows.clear();
      for (const { statuses, ...asset } of data.items) {
        const input = Object.fromEntries(Object.keys(assetFields).map((field) => [field, asset[field]]));
        addAsset({ ...input, quantity: asset.quantity }, statuses);
      }
    }
    for (const { id, input, excluded, statuses } of targetFields) {
      const entry = data.targets[id];
      input.value = entry.value ?? "";
      excluded.checked = entry.excluded;
      entry.statuses.forEach((value, index) => { statuses.selects[index].value = value; });
    }
    setExampleCosts(data.economy.options);
    if (saved.offerNotes?.length) {
      offerDiscussion = {
        key: offerKey(readProposal()), draft: "",
        turns: saved.offerNotes.map((note) => ({ ...note, included: true })),
      };
    }
    showStep(saved.step, { validate: false });
  }

  form.querySelector("#proposal-save-draft").addEventListener("click", () => saveDraft());
  form.querySelector("#proposal-save-document").addEventListener("click", saveProposalDocument);
  form.querySelector("#proposal-open-draft").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", openDraft);
  window.addEventListener("beforeunload", (event) => {
    if (dirty || ownDraft?.dirty) event.preventDefault();
  });

  form.addEventListener("input", ({ target }) => {
    if (target === fileInput) return;
    if (target === form.elements.months) periodEdited = true;
    const targetField = targetFields.find(({ input }) => target === input);
    const asset = target.closest("#proposal-assets fieldset");
    const workRow = Array.from(rows.values()).find(({ workInput }) => workInput === target);
    const statuses = targetField?.statuses || rows.get(asset)?.statuses || workRow?.statuses;
    if (statuses) for (const select of statuses.selects) select.value = "pending";
    if (target === form.elements.monitoring || target === form.elements.monitoringDetails) {
      for (const select of monitoringStatuses.selects) select.value = "pending";
    }
    const option = variantFields.findIndex(({ type, organization, source }) =>
      target === type || target === organization || target === source);
    if (option !== -1) {
      for (const row of rows.values()) row.statuses.selects[option].value = "pending";
      for (const requirement of targetFields) requirement.statuses.selects[option].value = "pending";
      monitoringStatuses.selects[option].value = "pending";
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
  function startNewCalculation({ focus = true } = {}) {
    ownDraft = null;
    startNewConversation({ focus: false });
    reset();
    showStep(0, { focus });
  }

  function requestNewCalculation(forImport = false) {
    if (example) return;
    if (!dirty && !intakeStarted && step === 0 && !consultationState().active && !conversation.length && !input.value.trim()) {
      if (forImport) globalThis.ServicePilotWorkspace.openSpecification({ newCalculation: true });
      else startNewCalculation();
      return;
    }
    resetForImport = forImport;
    resetNote.textContent = forImport
      ? "После применения спецификации новый расчёт заменит текущую форму и AI-диалог. Скачайте черновик (JSON), если хотите позже продолжить текущий расчёт."
      : "Новый расчёт очистит форму конструктора и AI-диалог. Скачайте черновик (JSON), если хотите позже открыть этот расчёт и продолжить с текущего шага.";
    resetConfirm.textContent = forImport ? "Перейти к загрузке" : "Очистить и начать новый";
    resetConfirm.title = forImport ? "Выбрать файл. Очистка произойдёт при подтверждении проверенных позиций." : "Очистить форму и чат и перейти к шагу «Инфраструктура»";
    resetStatus.textContent = "";
    resetDialog.showModal();
  }

  for (const button of [resetButton, homeManualNew, document.querySelector("#consultation-reset")]) {
    button.addEventListener("click", () => requestNewCalculation());
  }
  homeImportNew.addEventListener("click", () => requestNewCalculation(true));
  resetDialog.querySelector("#proposal-reset-save").addEventListener("click", () => {
    saveDraft((message, invalid) => {
      const next = resetForImport ? "перейдите к загрузке" : "начните новый расчёт";
      resetStatus.textContent = invalid ? message : `Скачивание началось. Проверьте, что файл появился в загрузках, затем ${next}.`;
    });
  });
  resetConfirm.addEventListener("click", () => {
    resetDialog.close();
    if (resetForImport) globalThis.ServicePilotWorkspace.openSpecification({ newCalculation: true });
    else startNewCalculation();
  });
  const exitDialog = document.querySelector("#workspace-exit-dialog");
  const exitStatus = exitDialog.querySelector("#workspace-exit-status");
  const exitSave = exitDialog.querySelector("#workspace-exit-save");
  document.querySelector("#workspace-exit").addEventListener("click", () => {
    exitStatus.textContent = "";
    exitSave.hidden = !consultationState().active && !dirty;
    exitDialog.querySelector("#workspace-exit-example-note").hidden = !example || !ownDraft?.dirty;
    exitDialog.showModal();
  });
  exitSave.addEventListener("click", () => saveDraft((message) => { exitStatus.textContent = message; }));
  exitDialog.querySelector("#workspace-exit-confirm").addEventListener("click", () => {
    exitDialog.close();
    startNewCalculation({ focus: false });
    window.close();
    globalThis.ServicePilotWorkspace.show("finished", { focus: true });
  });
  form.querySelector("#proposal-exit-example").addEventListener("click", exitExample);
  for (const link of document.querySelectorAll("[data-open-constructor]")) {
    link.addEventListener("click", (event) => {
      if (!example) return;
      event.preventDefault();
      exitExample();
    });
  }
  document.querySelector("[data-load-example]").addEventListener("click", loadExample);
  document.querySelector("[data-load-mixed-example]").addEventListener("click", loadMixedExample);
  steps.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
  next.addEventListener("click", () => showStep(step === 3 ? 0 : step + 1));
  back.addEventListener("click", () => showStep(step - 1, { validate: false }));
  const intakeDialog = document.querySelector("#proposal-intake-review");
  const intakePreview = intakeDialog.querySelector("#proposal-intake-preview");
  const intakeApply = intakeDialog.querySelector("#proposal-intake-apply");
  let reviewedIntake = null;
  let cleanupCheckbox = null;

  function normalizeName(value = "") {
    return value.trim().replace(/\s+/g, " ").toLowerCase();
  }

  function intakeDisplay(key, value) {
    if (key === "family") return equipment.find(({ id }) => id === value)?.name || value;
    if (key === "type") return supportTypes[value] || value;
    if (key === "monitoring") return monitoringLabels[value] || value;
    return severityLabels[value] || fallbackLabels[value] || contractLabels[value] || value;
  }

  function planIntake(intake) {
    const additions = [];
    const kept = [];
    const writes = [];
    let nextCount = activeVariants();
    let firstStep = 3;

    function offer(control, key, value, panel, group = "", label = intakeLabels[key]) {
      const current = control?.value.trim();
      if (!control || current === String(value)) return;
      const title = group ? `${group} · ${label}` : label;
      const defaultPeriod = control === form.elements.months && !periodEdited;
      if ((current && current !== "unknown" && !defaultPeriod) || (control.disabled && panel < 2)) {
        kept.push(`${title} — оставлено текущее значение`);
        return;
      }
      additions.push(`${title} — ${intakeDisplay(key, value)}`);
      writes.push(() => {
        control.value = value;
        control.dispatchEvent(new Event("input", { bubbles: true }));
      });
      firstStep = Math.min(firstStep, panel);
    }

    for (const [key, value] of Object.entries(intake.info)) offer(form.elements[key], key, value, key === "customer" ? 0 : 1);
    for (const [key, value] of Object.entries(intake.sla)) offer(form.elements[key], key, value, 1);
    for (const [key, value] of Object.entries(intake.economy)) offer(form.elements[key], key, value, 2);

    const obsolete = Array.from(rows).filter(([asset, row]) => {
      const current = readAsset(asset, row, optionNames.length);
      return !current.work && current.statuses.every((status) => status === "pending") &&
        intake.processReferences?.some((name) => isProcessContextRow(current, name));
    }).map(([asset]) => asset);
    const claimedAssets = new Set(obsolete);
    const seenSystems = new Set();
    for (const system of intake.systems) {
      const name = assetTitle(system);
      const identity = [system.family, system.vendor, system.model, system.location, system.process, system.impact, String(system.quantity ?? "")]
        .map((value) => normalizeName(value)).join("|");
      if (seenSystems.has(identity)) continue;
      seenSystems.add(identity);
      const partialIdentity = ["family", "vendor", "location", "process", "impact"].filter((key) => system[key]);
      const matches = Array.from(rows).filter(([asset, row]) => {
        if (claimedAssets.has(asset)) return false;
        const saved = readAsset(asset, row);
        if (!system.model) {
          if (!system.family) {
            return partialIdentity.length > 0 &&
              partialIdentity.every((key) => normalizeName(saved[key]) === normalizeName(system[key]));
          }
          return !saved.model && saved.family === system.family &&
            (!saved.quantity || !system.quantity || saved.quantity === system.quantity) &&
            ["vendor", "location", "process"].every((key) =>
              !saved[key] || !system[key] || normalizeName(saved[key]) === normalizeName(system[key]));
        }
        return normalizeName(saved.model) === normalizeName(system.model) &&
          (!saved.vendor || !system.vendor || normalizeName(saved.vendor) === normalizeName(system.vendor)) &&
          (!saved.location || !system.location || normalizeName(saved.location) === normalizeName(system.location));
      });
      if (matches.length > 1) {
        kept.push(`${name} — несколько совпадений; проверьте площадку`);
        continue;
      }
      const entry = matches[0] || Array.from(rows).find(([asset, row]) =>
        !claimedAssets.has(asset) && !hasAsset(readAsset(asset, row)) && !row.workInput.value.trim());
      if (entry) {
        const [asset, row] = entry;
        claimedAssets.add(asset);
        for (const [key, value] of Object.entries(system)) {
          offer(key === "work" ? row.workInput : asset.elements[key], key, value, key === "work" ? 1 : 0, name);
        }
      } else {
        for (const [key, value] of Object.entries(system)) {
          additions.push(`${name} · ${intakeLabels[key]} — ${intakeDisplay(key, value)}`);
        }
        writes.push(() => addAsset(system));
        firstStep = 0;
      }
    }

    const claimedOptions = new Set();
    const seenOptions = new Set();
    for (const variant of intake.variants) {
      const { name, type, organization, source, costs } = variant;
      const group = name || supportTypes[type];
      const identity = name ? `name:${normalizeName(name)}` : `type:${type}`;
      if (seenOptions.has(identity)) continue;
      seenOptions.add(identity);
      const byName = name && variantFields.findIndex((fields, index) =>
        !claimedOptions.has(index) && normalizeName(variantName(fields, index)) === normalizeName(name));
      const matchesType = type ? variantFields.flatMap((fields, index) =>
        fields.type.value === type && !claimedOptions.has(index) ? [index] : []) : [];
      if (!name && matchesType.length > 1) {
        kept.push(`${group} — для переноса проверьте варианты вручную`);
        continue;
      }
      const blank = variantFields.findIndex((fields, index) => !claimedOptions.has(index) &&
        ![fields.title, fields.type, fields.organization, fields.source, ...costOptions[index].inputs.values()]
          .some((control) => control.value.trim()));
      const index = Number.isInteger(byName) && byName >= 0 ? byName :
        !name && matchesType.length === 1 ? matchesType[0] : blank;
      if (index < 0) {
        kept.push(`${group} — для переноса проверьте варианты вручную`);
        continue;
      }
      claimedOptions.add(index);
      nextCount = Math.max(nextCount, index + 1);
      const fields = variantFields[index];
      const variantValues = { name, type, organization, source };
      for (const [key, value] of Object.entries(variantValues)) {
        if (value !== undefined) offer(key === "name" ? fields.title : fields[key], key, value, 1, group);
      }
      for (const [key, value] of Object.entries(costs)) {
        offer(costOptions[index].inputs.get(key), key, value, 2, group, intakeCosts[key]);
      }
    }
    return { additions, kept, writes, nextCount, firstStep, obsolete };
  }

  function intakeSection(title, entries) {
    if (!entries.length) return;
    const section = element("section", "", "proposal-block");
    section.append(element("h3", title), list(entries));
    intakePreview.append(section);
  }

  function canPopulateFromChat() {
    return !intakeStarted && !readItems().length;
  }

  function reviewIntake(data) {
    if (!canPopulateFromChat()) return;
    reviewedIntake = data;
    const { additions, kept, obsolete } = planIntake(data);
    cleanupCheckbox = null;
    intakePreview.replaceChildren();
    intakeDialog.querySelector("#proposal-intake-note").textContent = example
      ? "Сейчас открыт учебный пример. Данные попадут в него и останутся учебными. Свой черновик можно открыть после выхода из примера."
      : "Приложение заполнит пустые поля. Проверьте значения перед переносом.";
    if (data.commonProcess) {
      intakePreview.append(element("p", `Общий зависимый процесс для указанных групп оборудования — «${data.commonProcess}». Проверьте эту привязку перед переносом.`));
    }
    intakeSection("Будет добавлено", additions);
    intakeSection("Сохранены текущие значения", kept);
    intakeSection("Что ещё нужно уточнить", data.questions);
    const hasUpdates = Boolean(additions.length || data.questions.length);
    if (obsolete.length) {
      cleanupCheckbox = control("removeObsoleteProcessRows", "checkbox");
      const label = element("label", "", "proposal-check");
      const names = [...new Set(obsolete.map((asset) => {
        const { process, model } = readAsset(asset, rows.get(asset));
        return process || model;
      }))].map((name) => `«${name}»`).join(", ");
      label.append(cleanupCheckbox, element("span",
        `Убрать ранее добавленные строки из списка оборудования (${obsolete.length}): ${names}.`));
      intakePreview.append(label);
      cleanupCheckbox.addEventListener("change", () => { intakeApply.disabled = !hasUpdates && !cleanupCheckbox.checked; });
    }
    if (!intakePreview.childElementCount) intakePreview.append(element("p", "Новых данных для переноса пока нет."));
    intakeApply.disabled = !hasUpdates;
    if (!intakeDialog.open) intakeDialog.showModal();
  }

  const specificationReview = document.querySelector("#specification-review");
  const specificationRows = specificationReview.querySelector("#specification-review-rows");
  const specificationFilter = specificationReview.querySelector("#specification-review-filter");
  const specificationAction = specificationReview.querySelector("#specification-review-action");
  const specificationHelp = specificationReview.querySelector("#specification-review-help");
  const specificationStatus = specificationReview.querySelector("#specification-review-status");
  const specificationApply = specificationReview.querySelector("#specification-review-apply");
  const specificationPrev = specificationReview.querySelector("#specification-review-prev");
  const specificationNext = specificationReview.querySelector("#specification-review-next");
  const specificationPage = specificationReview.querySelector("#specification-review-page");
  const specificationRowFields = ["family", "vendor", "model", "quantity", "location"];
  const specificationPageSize = 8;
  let specificationDraft;

  function updateSpecificationSelection() {
    const selected = specificationDraft.rows.filter(({ included }) => included).length;
    specificationApply.disabled = selected === 0;
    specificationStatus.textContent = selected ? `Выбрано для переноса: ${selected}` : "Отметьте хотя бы одну позицию.";
    specificationHelp.textContent = specificationDraft.newCalculation
      ? "После подтверждения здесь начнётся новый расчёт с выбранными системами."
      : specificationAction.value === "replace"
      ? "Существующие карточки оборудования и заполненные в них детали будут заменены выбранными строками."
      : "Уже заполненные поля в совпадающих карточках сохраняются. Комплектующие исходно не отмечены.";
  }

  function specificationRow(row, index) {
    const group = element("fieldset", "", "proposal-subcard");
    group.append(element("legend", `Позиция ${index + 1}`));
    const include = control("specification-include", "checkbox", { checked: row.included });
    const checkbox = element("label", "", "spec-review-check");
    checkbox.append(include, element("span", "Перенести в конструктор"));
    include.addEventListener("change", () => {
      row.included = include.checked;
      updateSpecificationSelection();
    });
    const fields = element("div", "", "spec-review-fields");
    for (const key of specificationRowFields) {
      let input;
      if (key === "family") {
        input = element("select");
        input.name = key;
        input.add(new Option("Уточняется", ""));
        for (const { id, name } of equipment) input.add(new Option(name, id));
      } else if (key === "quantity") {
        input = control(key, "number", { min: 1, max: 1_000_000, step: 1, inputMode: "numeric" });
      } else {
        input = control(key, "text", { maxLength: key === "vendor" ? 100 : 160 });
      }
      input.value = row.values[key] ?? "";
      input.addEventListener("input", () => {
        row.values[key] = input.value;
        if (key === "quantity") row.badQuantity = !input.validity.valid;
        updateSpecificationSelection();
      });
      fields.append(field(key === "model" ? "Модель или система" : intakeLabels[key], input));
    }
    group.append(checkbox, fields);
    return group;
  }

  function renderSpecificationReview() {
    const { rows, page } = specificationDraft;
    const visible = rows.filter(({ group }) => group === specificationFilter.value);
    const start = page * specificationPageSize;
    const pageRows = visible.slice(start, start + specificationPageSize);
    specificationRows.replaceChildren(...pageRows.map((row, index) => specificationRow(row, start + index)));
    if (!pageRows.length) specificationRows.append(element("p", "Для этой группы позиции не найдены.", "proposal-help"));
    specificationPage.textContent = visible.length ? `${start + 1}–${start + pageRows.length} из ${visible.length}` : "";
    specificationPrev.parentElement.hidden = visible.length <= specificationPageSize;
    specificationPrev.disabled = page === 0;
    specificationNext.disabled = start + pageRows.length >= visible.length;
    specificationRows.parentElement.scrollTop = 0;
    updateSpecificationSelection();
  }

  function openSpecificationReview(data, newCalculation) {
    const components = data.components || [];
    specificationDraft = {
      rows: [
        ...data.systems.map((values) => ({ values: { ...values }, group: "systems", included: true })),
        ...components.map((values) => ({ values: { ...values }, group: "components", included: false })),
      ],
      questions: data.questions, page: 0, newCalculation,
    };
    specificationFilter.options[0].text = `Базовые системы (${data.systems.length})`;
    specificationFilter.options[1].text = `Комплектующие и доп. позиции (${components.length})`;
    specificationFilter.options[1].disabled = !components.length;
    specificationFilter.value = data.systems.length ? "systems" : "components";
    specificationAction.value = "merge";
    specificationAction.closest("label").hidden = newCalculation;
    specificationApply.textContent = newCalculation ? "Очистить прежний расчёт и применить" : "Применить и открыть конструктор";
    const note = specificationReview.querySelector("#specification-review-note");
    note.textContent = newCalculation ? "Проверьте позиции для нового расчёта. Если закрыть это окно, текущий расчёт останется в форме."
      : example ? "Открыт учебный пример. Перенос изменит список внутри примера."
      : "Исправьте модели, количество и площадки прямо здесь. Снимите отметку с лишних строк.";
    const questions = specificationReview.querySelector("#specification-review-questions");
    questions.hidden = !data.questions.length;
    questions.open = data.questions.length > 0;
    questions.querySelector("ul").replaceChildren(...data.questions.map((question) => element("li", question)));
    specificationReview.showModal();
    renderSpecificationReview();
  }

  specificationFilter.addEventListener("change", () => {
    specificationDraft.page = 0;
    renderSpecificationReview();
  });
  specificationAction.addEventListener("change", updateSpecificationSelection);
  for (const [button, direction] of [[specificationPrev, -1], [specificationNext, 1]]) {
    button.addEventListener("click", () => {
      specificationDraft.page += direction;
      renderSpecificationReview();
      if (button.disabled) specificationRows.querySelector("input")?.focus({ preventScroll: true });
    });
  }
  specificationReview.addEventListener("close", () => {
    if (!specificationReview.open) specificationDraft = null;
  });
  specificationApply.addEventListener("click", () => {
    const selected = specificationDraft.rows.filter(({ included }) => included);
    if (!selected.length) return;
    const invalid = selected.find(({ values, badQuantity }) => badQuantity || !(values.family || values.model?.trim()));
    if (invalid) {
      specificationFilter.value = invalid.group;
      const index = specificationDraft.rows.filter(({ group }) => group === invalid.group).indexOf(invalid);
      specificationDraft.page = Math.floor(index / specificationPageSize);
      renderSpecificationReview();
      specificationStatus.textContent = invalid.badQuantity
        ? "Количество должно быть целым положительным числом или пустым."
        : "Укажите тип или модель позиции, либо снимите её отметку.";
      const row = specificationRows.children[index % specificationPageSize];
      const input = row.querySelector(invalid.badQuantity ? "[name=quantity]" : "[name=model]");
      input.focus();
      return;
    }
    const systems = selected.map(({ values }) => Object.fromEntries(specificationRowFields.flatMap((key) => {
      const value = String(values[key] ?? "").trim();
      return value ? [[key, key === "quantity" ? Number(value) : value]] : [];
    })));
    if (specificationDraft.newCalculation) {
      startNewCalculation({ focus: false });
    } else if (specificationAction.value === "replace") {
      const hasCurrent = readItems().length || Array.from(rows.values()).some(({ workInput }) => workInput.value.trim());
      if (hasCurrent && !window.confirm("Заменить текущий список оборудования? Существующие карточки и их детали будут удалены.")) return;
      rows.clear();
      assetList.replaceChildren();
      coverageList.replaceChildren();
    }
    const { writes, kept } = planIntake({ systems, info: {}, sla: {}, economy: {}, variants: [] });
    for (const write of writes) write();
    if (readItems().length > specificationPageSize) {
      for (const asset of rows.keys()) asset.querySelector("details").open = false;
    }
    intakeQuestions = [...new Set([...intakeQuestions, ...specificationDraft.questions])].slice(0, 20);
    form.querySelector("#proposal-intake-questions").open = Boolean(intakeQuestions.length);
    dirty = true;
    specificationReview.close();
    showStep(0, { validate: false });
    showFileStatus(kept.length
      ? "Импорт завершён. Уже заполненные поля в совпадающих карточках сохранены."
      : "Выбранные позиции перенесены в конструктор.");
  });

  globalThis.ServicePilotProposalReview = {
    canPopulateFromChat,
    consultationState,
    consultationContext,
    consultationSummary,
    openStep: showStep,
    requestNewImport: () => requestNewCalculation(true),
    open: (data, { source, newCalculation = false } = {}) => source === "file"
      ? openSpecificationReview(data, newCalculation) : reviewIntake(data),
  };
  intakeDialog.querySelector("#proposal-intake-close").addEventListener("click", () => intakeDialog.close());
  intakeDialog.addEventListener("close", () => {
    if (!intakeDialog.open) reviewedIntake = null;
  });
  intakeApply.addEventListener("click", () => {
    if (!reviewedIntake || !canPopulateFromChat()) return;
    const { writes, nextCount, firstStep, obsolete } = planIntake(reviewedIntake);
    form.elements.variantCount.value = nextCount;
    if (reviewedIntake.variants.length) comparisonFields.open = true;
    for (const write of writes) write();
    if (cleanupCheckbox?.checked) obsolete.forEach(removeAsset);
    intakeQuestions = [...new Set([...intakeQuestions, ...reviewedIntake.questions])].slice(0, 20);
    const questions = form.querySelector("#proposal-intake-questions");
    questions.open = Boolean(intakeQuestions.length);
    dirty = true;
    intakeDialog.close();
    showStep(firstStep === 3 ? 0 : firstStep, { validate: false });
  });

  function serviceSnapshot(data, model) {
    const { customer, scopeNote, monitoring, monitoringDetails, monitoringStatuses, items, targets, variants } = data;
    const { decision, coverage, unspecified } = model;
    return {
      customer, scopeNote, monitoring, monitoringDetails, monitoringStatuses, учебныйПример: example,
      items: items.map((item) => Object.fromEntries(Object.entries(item).filter(([, value]) => value !== "" && value !== null))),
      targets, variants, coverage, unspecified, decision: { choice: decision.choice, candidate: decision.candidate },
    };
  }

  function prepareServiceReview() {
    const data = readProposal();
    if (!data.items.length || serviceController || !validateFields(form)) return;
    const model = buildProposal(data);
    const { economy } = data;
    serviceReviewContent.replaceChildren(
      element("p", "После подтверждения AI подготовит состав работ и обоснование SLA. Затраты и сравнение рассчитает приложение. Чтобы исправить данные, вернитесь к редактированию."),
      labelledReason("Заказчик или проект", data.customer || "Уточняется"),
      element("h3", `Системы · ${model.assets.length}`),
      list(model.assets.map(({ title, item }) => `${title} · ${item.quantity ?? "количество уточняется"}${item.location ? ` · ${item.location}` : ""}${item.process ? ` · процесс: ${item.process}` : ""}${item.impact ? ` · ${item.impact}` : ""}${item.work ? ` · работы: ${item.work}` : ""}`)),
      element("h3", "Условия поддержки"),
      list([
        ...model.targets.map(({ name, value }) => `${name} — ${value}`),
        data.monitoring !== "required" && `Мониторинг — ${monitoringLabels[data.monitoring] || "уточняется"}${data.monitoringDetails ? ` · ${data.monitoringDetails}` : ""}`,
        data.scopeNote,
        model.unspecified.length && `Уточнить: ${model.unspecified.join(", ")}.`,
      ].filter(Boolean)),
      element("h3", "Данные для экономики"),
      element("p", `Период — ${economy.months} мес. Потери за час — ${rubles(economy.downtimeRate)}. ${model.decision.title}.`),
      list([
        `Процесс для оценки простоя — ${economy.downtimeScope || "уточняется"}`,
        `Основание стоимости часа — ${economy.rateSource || "уточняется"}`,
        economy.likeForLike ? "Сопоставимость данных отмечена." : "Сопоставимость данных требует проверки.",
      ]),
    );
    model.variants.forEach(({ name, type, organization }, index) => {
      const option = economy.options[index];
      serviceReviewContent.append(
        element("h4", name),
        list([
          type && `Модель — ${type}`,
          organization,
          `Источник условий и цены — ${data.sources[index] || "уточняется"}`,
          ...costFields.map(({ name, label }) => `${label} — ${formatCostField(name, option[name])}`),
        ].filter(Boolean)),
      );
    });
    openProposalFlowDialog(serviceDialog);
  }

  function openProposalFlowDialog(dialog) {
    const viewport = window.visualViewport;
    const fitViewport = () => {
      dialog.style.setProperty("--flow-viewport-top", `${viewport?.offsetTop ?? 0}px`);
      dialog.style.setProperty("--flow-viewport-left", `${viewport?.offsetLeft ?? 0}px`);
      dialog.style.setProperty("--flow-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      dialog.style.setProperty("--flow-viewport-width", `${viewport?.width ?? window.innerWidth}px`);
    };
    fitViewport();
    dialog.showModal();
    dialog.querySelector(".proposal-flow-scroll").scrollTop = 0;
    window.addEventListener("resize", fitViewport);
    viewport?.addEventListener("resize", fitViewport);
    viewport?.addEventListener("scroll", fitViewport);
    dialog.addEventListener("close", () => {
      window.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("scroll", fitViewport);
    }, { once: true });
  }

  async function sendServiceProposal() {
    if (serviceController) return;
    const data = readProposal();
    const key = JSON.stringify(data);
    const model = buildProposal(data);
    const snapshot = JSON.stringify(serviceSnapshot(data, model));
    serviceDialog.close();
    serviceStatus.hidden = false;
    if (snapshot.length > 15_800) {
      serviceStatus.textContent = "Для одного запроса слишком много подробностей. Сократите описания или отдельно рассчитайте независимые контуры. Текущий отчёт можно сохранить.";
      return;
    }
    const messages = [];
    for (let offset = 0; offset < snapshot.length; offset += 3500) {
      messages.push({ role: "user", content: snapshot.slice(offset, offset + 3500) });
    }
    const preferred = data.variants[model.decision.choice]?.type;
    const controller = new AbortController();
    serviceController = controller;
    serviceReview.disabled = form.querySelector("#proposal-regenerate").disabled = true;
    serviceStatus.textContent = "AI готовит индивидуальное предложение…";
    try {
      const result = await globalThis.ServicePilotWorkspace.request("service-proposal", { messages, preferred }, {
        signal: controller.signal, onRetry: () => { serviceStatus.textContent = "AI повторяет запрос…"; },
      });
      if (key !== JSON.stringify(readProposal())) {
        serviceStatus.textContent = "Исходные данные изменились. Проверьте обновлённые поля и отправьте их заново.";
        return;
      }
      serviceDraft = { key, result };
      if (step === 3 && !form.closest("[data-workspace-view]").hidden) {
        renderReport();
        if (document.activeElement === document.body) form.querySelector("#proposal-word").focus({ preventScroll: true });
      }
      serviceStatus.textContent = "Предложение готово. Состав работ и пояснение по SLA добавлены к расчёту.";
    } catch (error) {
      if (!controller.signal.aborted) serviceStatus.textContent = error.message;
    } finally {
      if (serviceController === controller) {
        serviceController = undefined;
        serviceReview.disabled = form.querySelector("#proposal-regenerate").disabled = false;
      }
    }
  }

  document.addEventListener("servicepilot:view", ({ detail }) => {
    if (detail === "proposal" && step === 3) renderReport();
  });
  serviceReview.addEventListener("click", prepareServiceReview);
  form.querySelector("#proposal-regenerate").addEventListener("click", prepareServiceReview);
  serviceDialog.querySelector("#service-proposal-send").addEventListener("click", sendServiceProposal);

  const discussionTopics = [
    "Помоги уточнить инфраструктуру и её критичность. Задай до трёх вопросов о зависимых процессах, резерве, гарантиях или запчастях.",
    "Помоги уточнить SLA. Укажи до трёх условий, которые нужно проверить у исполнителя. Разделяй реакцию, прибытие инженера, восстановление и допустимую потерю данных.",
    "Помоги проверить исходные данные для сравнения затрат. Укажи до трёх допущений, которые стоит проверить в первую очередь. Не выдумывай отсутствующие цифры.",
  ];

  function discuss(topic, status) {
    const data = readProposal();
    const proposal = buildProposal(data);
    const option = proposal.decision.choice ?? proposal.decision.candidate ?? 1;
    const variant = proposal.variants[option];
    const systems = proposal.assets.slice(0, topic === 0 ? 6 : 3).map(({ title, zone, item, statuses }) =>
      `${title} · ${zone} · ${item.process || "процесс уточняется"} · ${item.impact || "последствия уточняются"}. Покрытие: ${coverageLabels[statuses[option]]}.`);
    const terms = proposal.targets.map(({ name, value, statuses }) =>
      `${name} — ${value}, ${coverageLabels[statuses[option]]}.`);
    const estimates = proposal.costs.estimates || [];
    const costs = data.economy.options.map(({ downtimeHours, downtimeSource }, index) => {
      const estimate = estimates[index];
      return `${proposal.variants[index].name}: прямые затраты ${rubles(estimate?.direct)}, простой ${hours(downtimeHours)}, итог ${rubles(estimate?.total)}. Основание: ${downtimeSource || "требует уточнения"}.`;
    });
    const economics = [
      `Период: ${data.economy.months ?? "уточнить"} мес. Потери за час: ${rubles(data.economy.downtimeRate)}. Основание: ${data.economy.rateSource || "уточняется"}.`,
      `Сопоставимость: ${proposal.comparable ? "пользователь отметил" : "требует проверки"}.`,
      ...costs,
    ];
    const prompts = [
      systems,
      [`Обсуждаемый вариант: ${variant.name}. ${variant.organization}`, ...terms, ...systems],
      economics,
    ];
    const message = [
      discussionTopics[topic],
      example && "Учебный пример, все данные условные.",
      ...prompts[topic],
    ].filter(Boolean).join("\n");
    status.hidden = false;
    status.textContent = "";
    prepareDraft(message.length > 3000 ? `${message.slice(0, 2980)}…` : message, status);
    status.hidden = !status.textContent;
  }

  form.querySelector("#proposal-step-advice").addEventListener("click", () =>
    discuss(step, form.querySelector("#proposal-advice-status")));

  const calculationCostDialog = document.querySelector("#calculation-cost-dialog");
  const calculationCostResult = calculationCostDialog.querySelector("#calculation-cost-result");
  document.querySelector("#open-calculation-costs").addEventListener("click", () => {
    const data = readProposal();
    const { costs, variants } = buildProposal(data);
    calculationCostResult.replaceChildren();
    if (example) calculationCostResult.append(element("p", "Учебный пример. Все цифры условные.", "proposal-sample-mark"));
    if (variants.length > 2) {
      calculationCostResult.append(element("p", "На узком экране таблицы можно прокручивать по горизонтали.", "proposal-help proposal-scroll-hint"));
    }
    renderCosts(data, costs, variants.map(({ name }) => name), calculationCostResult);
    calculationCostDialog.showModal();
  });
  calculationCostDialog.querySelector("#edit-calculation-costs").addEventListener("click", () => {
    calculationCostDialog.close();
    showStep(2);
  });

  const offerDialog = document.querySelector("#offer-discussion");
  const offerForm = offerDialog.querySelector("#offer-discussion-form");
  const offerQuestion = offerForm.querySelector("#offer-discussion-question");
  const offerSend = offerForm.querySelector("[type=submit]");
  const offerStatus = offerForm.querySelector("#offer-discussion-status");
  const offerMessages = offerDialog.querySelector("#offer-discussion-messages");

  function offerKey(data) {
    return JSON.stringify([example, data, intakeQuestions]);
  }

  function calculationSnapshot(data, model) {
    return {
      ...serviceSnapshot(data, model), next: model.decision.next,
      economics: data.economy, estimates: model.costs.estimates, comparable: model.comparable,
      breakEvenHours: model.costs.breakEvenHours, sources: data.sources,
    };
  }

  function consultationState(data = readProposal()) {
    return { active: example || JSON.stringify(data) !== emptyProposal, example };
  }

  function consultationSummary() {
    const data = readProposal();
    if (!consultationState(data).active) return undefined;
    const model = buildProposal(data);
    const systems = model.assets.slice(0, 5).map(({ title, item }) => [
      title, item.quantity != null && `${item.quantity} шт.`, item.location, item.process && `процесс «${item.process}»`,
    ].filter(Boolean).join(" · "));
    const requirements = model.targets.map(({ name, value }) => `${name} — ${value}`);
    if (data.monitoring && data.monitoring !== "required") {
      requirements.push(`Мониторинг — ${monitoringLabels[data.monitoring]}${data.monitoringDetails ? ` · ${data.monitoringDetails}` : ""}`);
    }
    const estimates = model.costs.estimates;
    const totalKnown = estimates?.every(({ total }) => total !== null);
    const costLabel = totalKnown ? `затраты с простоем за ${data.economy.months} мес.` : `прямые затраты за ${data.economy.months} мес.`;
    const coverage = model.variants.map(({ name }, index) => {
      const estimate = estimates?.[index];
      return `${name} — ${coverageLabels[model.coverage[index]].toLowerCase()}${estimate ? ` · ${rubles(totalKnown ? estimate.total : estimate.direct)}` : ""}`;
    });
    const missingProcess = data.items.some(({ process }) => !process);
    const missingLocation = data.items.some(({ location }) => !location);
    const coveragePending = model.coverage.includes("pending");
    const allHaveGaps = model.coverage.every((status) => status === "gap");
    const questions = [
      missingProcess && "Укажите зависимые процессы для оставшихся позиций.",
      missingLocation && "Укажите площадки для оставшихся позиций.",
      model.unspecified.length > 0 && `Уточните применимые условия: ${model.unspecified.join(", ").toLowerCase()}.`,
      data.items.length > 0 && coveragePending && "Подтвердите, какие работы и сроки входят в варианты поддержки.",
      allHaveGaps && "Найдите вариант, который покрывает обязательные условия поддержки.",
      Boolean(estimates) && !totalKnown && "Уточните потери и ожидаемые часы простоя для полного сравнения.",
      Boolean(estimates) && totalKnown && !model.comparable && "Сверьте объём поддержки, период, НДС и источники цифр.",
    ].filter(Boolean);
    const next = !systems.length || missingProcess || missingLocation ? { step: 0, label: "Проверить инфраструктуру" }
      : model.unspecified.length || coveragePending || allHaveGaps ? { step: 1, label: "Проверить условия поддержки" }
        : !totalKnown || !model.comparable ? { step: 2, label: "Проверить экономику" }
          : { step: 3, label: "Посмотреть предложение" };
    return {
      example, systems, moreSystems: data.items.length - systems.length,
      requirements, coverage, questions, next,
      costs: estimates ? `В строках показаны ${costLabel}.` : "Сравнение затрат пока не заполнено.",
    };
  }

  function consultationContext() {
    const data = readProposal();
    if (!consultationState(data).active) return undefined;
    const { items, ...summary } = calculationSnapshot(data, buildProposal(data));
    const included = [];
    // Leave room for chat history and keep complete rows when the inventory is large.
    let remaining = 16_000 - JSON.stringify({ ...summary, items: [], omittedSystems: items.length }).length;
    for (const item of items) {
      remaining -= JSON.stringify(item).length + 1;
      if (remaining < 0) break;
      included.push(item);
    }
    return JSON.stringify({ ...summary, items: included, omittedSystems: items.length - included.length });
  }

  function offerContext(data, model) {
    const draft = serviceDraft?.key === JSON.stringify(data) ? serviceDraft.result : undefined;
    return JSON.stringify({ ...calculationSnapshot(data, model), proposal: draft, questions: intakeQuestions });
  }

  function renderOfferDiscussion(discussion) {
    offerMessages.replaceChildren();
    for (const turn of discussion.turns) {
      const card = element("article", "", "offer-discussion-answer proposal-block");
      const button = element("button", "", "equipment-button");
      button.type = "button";
      const update = () => {
        button.textContent = turn.included ? "Убрать примечание" : "Добавить как примечание";
        button.setAttribute("aria-pressed", String(turn.included));
      };
      update();
      button.addEventListener("click", () => {
        if (!turn.included && discussion.turns.filter(({ included }) => included).length >= maxOfferNotes) {
          offerStatus.textContent = `Можно сохранить до ${maxOfferNotes} примечаний.`;
          return;
        }
        turn.included = !turn.included;
        update();
        dirty = true;
        renderReport();
        offerStatus.textContent = turn.included ? "Примечание добавлено в предложение, TXT и PDF." : "Примечание убрано.";
      });
      card.append(element("strong", turn.question), element("p", turn.reply), button);
      offerMessages.append(card);
    }
    offerMessages.scrollTop = offerMessages.scrollHeight;
  }

  form.querySelector("#proposal-discuss").addEventListener("click", () => {
    const data = readProposal();
    if (!data.items.length) return;
    const key = offerKey(data);
    if (offerDiscussion?.key !== key) offerDiscussion = { key, turns: [], draft: "" };
    const model = buildProposal(data);
    offerDialog.querySelector("#offer-discussion-context").textContent =
      `${example ? "Учебный пример. " : ""}${data.customer || "Текущее предложение"} · ${data.items.length} поз. · ${model.decision.title}`;
    offerStatus.textContent = "";
    offerQuestion.value = offerDiscussion.draft;
    offerDialog.showModal();
    renderOfferDiscussion(offerDiscussion);
    offerQuestion.focus();
  });
  for (const button of form.querySelectorAll("[data-offer-step]")) {
    button.addEventListener("click", () => showStep(Number(button.dataset.offerStep)));
  }
  for (const button of document.querySelectorAll("[data-consultation-step]")) {
    button.addEventListener("click", () => {
      button.closest("dialog")?.close();
      showStep(Number(button.dataset.consultationStep));
    });
  }
  offerQuestion.addEventListener("input", () => {
    if (offerDiscussion) offerDiscussion.draft = offerQuestion.value;
  });
  offerDialog.addEventListener("close", () => {
    if (!offerDialog.open) offerReviewController?.abort();
  });
  offerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = offerQuestion.value.trim();
    const discussion = offerDiscussion;
    if (!discussion || !question || offerReviewController) return;
    const data = readProposal();
    if (discussion.key !== offerKey(data)) return;
    const context = offerContext(data, buildProposal(data));
    if (context.length > 28_000) {
      offerStatus.textContent = "Предложение слишком объёмное для одного обсуждения. Для консультации выделите нужный контур в отдельный расчёт.";
      return;
    }
    const messages = discussion.turns.slice(-3).flatMap(({ question, reply }) => [
      { role: "user", content: question }, { role: "assistant", content: reply.slice(0, 3300) },
    ]);
    messages.push({ role: "user", content: question });
    // The full proposal stays separate; keep only the latest complete exchanges under the chat budget.
    const encoder = new TextEncoder();
    while (messages.length > 1 && (messages.reduce((total, { content }) => total + content.length, 0) > 15_800 ||
        encoder.encode(JSON.stringify({ context, messages })).length > 98_000)) messages.splice(0, 2);
    const controller = new AbortController();
    offerReviewController = controller;
    offerQuestion.disabled = offerSend.disabled = true;
    offerStatus.textContent = "AI читает текущее предложение…";
    try {
      const { reply } = await globalThis.ServicePilotWorkspace.request("offer-review", { context, messages }, {
        signal: controller.signal, onRetry: () => { offerStatus.textContent = "AI повторяет запрос…"; },
      });
      if (controller.signal.aborted || discussion !== offerDiscussion || discussion.key !== offerKey(readProposal())) return;
      discussion.turns.push({ question, reply: reply.slice(0, 5000), included: false });
      offerQuestion.value = discussion.draft = "";
      offerStatus.textContent = "Ответ готов. Вы можете добавить его как примечание или задать следующий вопрос.";
      renderOfferDiscussion(discussion);
    } catch (error) {
      if (!controller.signal.aborted) offerStatus.textContent = error.message;
    } finally {
      if (offerReviewController === controller) {
        offerReviewController = undefined;
        offerQuestion.disabled = offerSend.disabled = false;
        if (offerDialog.open) offerQuestion.focus({ preventScroll: true });
      }
    }
  });

  const wordDialog = document.querySelector("#offer-word-dialog");
  const wordForm = wordDialog.querySelector("#offer-word-form");
  const wordPreview = wordDialog.querySelector("#offer-word-preview");
  const wordStatus = wordDialog.querySelector("#offer-word-status");
  const wordDownload = wordDialog.querySelector("#offer-word-download");
  const wordFields = ["customer", "recipient", "date", "city", "sender", "position"];
  const word = globalThis.ServicePilotOfferDocx;

  function offerDocumentSections(data, model, content) {
    const { assets, targets, variants, costs, decision, coverage, excluded, unspecified } = model;
    const option = decision.choice ?? decision.candidate;
    const sections = [];
    if (example) sections.push({ title: "Учебный пример", paragraphs: ["Инфраструктура, условия и суммы в примере условны."] });
    sections.push({
      title: "Рекомендация",
      paragraphs: [decision.title, variants[option]?.organization, decision.next].filter(Boolean),
    }, {
      title: "Состав работ",
      items: content.included,
    }, {
      title: "Оборудование и контур поддержки",
      table: [["Оборудование", "Кол-во", "Площадка", "Процесс"], assets.map(({ title, item }) => [
        title, item.quantity ?? "Уточнить", item.location || "Уточнить", item.process || "Уточнить",
      ]), [.40, .12, .23, .25], [1]],
      notes: assets.flatMap(({ title, item }) => item.work ? [`${title} — ${item.work}`] : []),
    });

    const sla = {
      title: "Требования к SLA",
      paragraphs: [
        content.slaReason,
        data.monitoring && data.monitoring !== "required" && `Мониторинг — ${monitoringLabels[data.monitoring].toLowerCase()}.`,
        data.monitoring !== "required" && data.monitoringDetails, data.scopeNote,
      ].filter(Boolean),
      notes: [
        unspecified.length && `Требуют уточнения: ${unspecified.join(", ")}.`,
        excluded.length && `Отмечены как необязательные: ${excluded.join(", ")}.`,
      ].filter(Boolean),
    };
    if (targets.length) {
      sla.table = [
        option === undefined ? ["Требование", "Нужное условие"] : ["Требование", "Нужное условие", `«${variants[option].name}»`],
        targets.map(({ name, value, statuses }) => option === undefined ? [name, value] : [name, value, coverageLabels[statuses[option]]]),
        option === undefined ? [.58, .42] : [.38, .23, .39],
      ];
    } else {
      sla.notes.unshift("Сроки и график поддержки пока требуют согласования.");
    }
    sections.push(sla);

    const economics = { title: "Стоимость и потери от простоя", paragraphs: [], notes: [] };
    const estimates = costs.estimates;
    if (estimates || data.economy.options.some(({ contract }) => contract !== null)) {
      economics.paragraphs.push(`Период оценки — ${data.economy.months} мес. Суммы в рублях.`);
      economics.table = [
        ["Вариант", "Договоры, ₽/мес.", "Прямые затраты", "Потери от простоя", "Всего"],
        variants.map(({ name }, index) => {
          const { direct, downtime, total } = estimates?.[index] || {};
          return [name, rubles(data.economy.options[index].contract), rubles(direct), rubles(downtime), rubles(total)];
        }),
        [.30, .17, .18, .18, .17], [1, 2, 3, 4],
      ];
      if (estimates?.every(({ total }) => total !== null)) {
        const pair = comparedCosts(data, model, option ?? optionForModel(data, content));
        if (pair) {
          const { name, other, selected, alternative } = pair;
          economics.notes.push(`«${name}» относительно «${other}» — прямые расходы ${compareAmount(selected.direct, alternative.direct)}, потери от простоя ${compareAmount(selected.downtime, alternative.downtime)}, итоговые затраты ${compareAmount(selected.total, alternative.total)}.`);
        }
      } else {
        economics.notes.push("Для полного сравнения нужно уточнить расходы или прогноз простоя.");
      }
      if (!model.comparable) economics.notes.push("Сравнение предварительное. Сверьте объём поддержки, период и источники цифр.");
      if (costs.breakEvenHours != null) economics.notes.push(`Порог окупаемости за период — ${hours(costs.breakEvenHours)} сокращения простоя.`);
      for (const [index, source] of data.sources.entries()) {
        if (source) economics.notes.push(`Источник для «${variants[index].name}» — ${source}`);
      }
    } else {
      economics.paragraphs.push("Стоимость поддержки требует уточнения по смете или предложению поставщика.");
    }
    sections.push(economics);
    const questions = [...new Set([...content.questions, ...intakeQuestions])];
    if (questions.length) sections.push({ title: "Что подтвердить", items: questions });
    if (option !== undefined && coverage[option] !== "covered") {
      sections.push({ title: "Условия заключения договора", paragraphs: [
        "Уточните покрытие, сроки и зоны ответственности. Зафиксируйте согласованные условия в договоре или внутреннем регламенте.",
      ] });
    }
    if (offerDiscussion?.key === offerKey(data)) {
      const notes = offerDiscussion.turns.filter(({ included }) => included)
        .map(({ question, reply }) => `${question}\n${reply}`);
      if (notes.length) sections.push({ title: "Примечания", paragraphs: notes });
    }
    return sections.filter(({ paragraphs, items, table, notes }) =>
      paragraphs?.length || items?.length || table || notes?.length);
  }

  function currentWordMetadata() {
    return Object.fromEntries(wordFields.map((name) => [name, wordForm.elements[name].value.trim()]));
  }

  function renderWordPreview() {
    const metadata = currentWordMetadata();
    const brand = element("div", "", "offer-word-brand");
    const logo = element("img");
    Object.assign(logo, { src: "/favicon.svg", alt: "", width: 36, height: 36 });
    brand.append(logo, element("strong", "ServicePilot"));
    const previewFields = (rows) => {
      const layout = element("dl", "", "offer-word-metadata");
      for (const [label, value] of rows) {
        const item = element("div");
        item.append(element("dt", label), element("dd", value));
        layout.append(item);
      }
      return layout;
    };
    wordPreview.replaceChildren(brand, element("h3", word.title), previewFields(word.metadataRows(metadata)));
    for (const item of wordSections) {
      const card = element("section", "", "offer-word-section");
      card.append(element("h4", item.title));
      for (const text of item.paragraphs || []) card.append(element("p", text));
      if (item.items?.length) card.append(list(item.items));
      if (item.table) {
        const [headers, rows] = item.table;
        const frame = element("div", "", "offer-word-table");
        frame.tabIndex = 0;
        frame.setAttribute("role", "region");
        frame.setAttribute("aria-label", item.title);
        frame.append(table(headers, rows, false));
        card.append(frame);
      }
      for (const note of item.notes || []) card.append(element("p", note, "offer-word-note"));
      wordPreview.append(card);
    }
    const signature = element("section", "", "offer-word-signature");
    signature.append(element("h4", "С уважением"), element("p", "Подпись", "offer-signature-line"), previewFields(word.senderRows(metadata)));
    wordPreview.append(signature);
  }

  form.querySelector("#proposal-word").addEventListener("click", () => {
    const data = readProposal();
    if (serviceDraft?.key !== JSON.stringify(data)) return;
    if (!wordMetadata) {
      const [date, month, year] = new Date().toLocaleDateString("ru-RU").split(".");
      wordMetadata = { customer: data.customer, recipient: "", date: `${year}-${month}-${date}`, city: "", sender: "", position: "" };
    }
    for (const name of wordFields) wordForm.elements[name].value = wordMetadata[name];
    wordSections = offerDocumentSections(data, buildProposal(data), serviceDraft.result);
    wordStatus.textContent = "";
    renderWordPreview();
    openProposalFlowDialog(wordDialog);
    wordForm.elements.customer.focus({ preventScroll: true });
  });
  wordForm.addEventListener("submit", (event) => event.preventDefault());
  wordForm.addEventListener("input", () => {
    wordMetadata = currentWordMetadata();
    dirty = true;
    renderWordPreview();
  });
  wordDownload.addEventListener("click", async () => {
    if (!wordForm.reportValidity() || serviceDraft?.key !== JSON.stringify(readProposal())) return;
    const now = new Date();
    const timestamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
    const filename = `ServicePilot-Offer-${timestamp}.docx`;
    wordStatus.textContent = "";
    wordDownload.disabled = true;
    try {
      const blob = new Blob([word.create(currentWordMetadata(), wordSections)], { type: word.mimeType });
      if (typeof window.showSaveFilePicker === "function") {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: "Документ Word", accept: { [word.mimeType]: [".docx"] } }],
          });
          const writer = await handle.createWritable();
          await writer.write(blob);
          await writer.close();
          wordStatus.textContent = "Предложение сохранено в выбранную папку.";
          return;
        } catch (error) {
          if (error.name === "AbortError") return;
          if (!["SecurityError", "NotSupportedError"].includes(error.name)) throw error;
        }
      }
      downloadFile(filename, blob);
      wordStatus.textContent = "Загрузка началась. Файл появится в папке загрузок браузера.";
    } catch {
      wordStatus.textContent = "Не удалось сохранить документ. Проверьте доступ к выбранной папке и повторите.";
    } finally {
      wordDownload.disabled = false;
    }
  });

  function printProposal() {
    document.body.classList.add("proposal-printing");
    try {
      window.print();
    } finally {
      document.body.classList.remove("proposal-printing");
    }
  }
  form.querySelector("#proposal-print").addEventListener("click", printProposal);
  form.querySelector("#proposal-print-preview").addEventListener("click", printProposal);

  const proposalViewport = window.visualViewport;
  if (proposalViewport) {
    function updateStepControlsInset() {
      const bottomInset = window.innerHeight - proposalViewport.height - proposalViewport.offsetTop;
      form.style.setProperty("--proposal-bottom-inset", `${Math.max(0, bottomInset)}px`);
    }
    proposalViewport.addEventListener("resize", updateStepControlsInset);
    proposalViewport.addEventListener("scroll", updateStepControlsInset);
    window.addEventListener("resize", updateStepControlsInset);
    updateStepControlsInset();
  }

  reset();
  showStep(0, { focus: false });
})();
