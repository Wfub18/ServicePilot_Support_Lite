(function (root) {
  const advisory = typeof module === "undefined"
    ? root.ServicePilotAdvisory
    : require("./advisory");

  const optionNames = ["Текущая схема", "Целевая поддержка"];
  const requirements = [
    { id: "window", name: "График", choices: ["Рабочие часы", "Расширенные часы", "24/7", "Смешанный график"] },
    { id: "reaction", name: "Реакция P1", unit: "мин" },
    { id: "arrival", name: "Прибытие инженера", unit: "ч" },
    { id: "recovery", name: "Восстановление сервиса (RTO)", unit: "ч" },
    { id: "dataLoss", name: "Допустимая потеря данных (RPO)", unit: "ч" },
  ];
  const coverageLabels = { pending: "Требует подтверждения", covered: "Соответствует", gap: "Есть разрыв" };
  const severityLabels = { stop: "Останавливает процесс", degraded: "Затрудняет работу", unknown: "Влияние уточняется" };
  const equipment = advisory.knowledge.equipment;

  function assetTitle(item) {
    const group = equipment.find(({ id }) => id === item.family);
    const model = [item.vendor, item.model].filter(Boolean).join(" ");
    return model || group?.name || "Система без названия";
  }

  function planAsset(item, statuses) {
    const group = equipment.find(({ id }) => id === item.family);
    const critical = item.severity === "stop";
    const measures = [group?.advice || equipment.at(-1).advice];
    if (item.fallback === "untested" || item.fallback === "none") {
      measures.push(item.fallback === "untested"
        ? "Провести пробное переключение. До проверки считать срок восстановления неподтверждённым."
        : "Оценить резерв, подмену или запас деталей и время их доставки.");
    }
    if (item.contract === "ending" || item.contract === "expired") {
      measures.push("До запроса цены проверить статус поддержки модели, дату окончания, доступность деталей и права на обновления.");
    }
    const questions = [];
    if (!item.family || !item.model || item.quantity === null) questions.push("Сверить состав, модели и количество.");
    if (!item.location) questions.push("Уточнить площадку и допуск инженера.");
    if (!item.process || item.severity === "unknown" || !item.impact) questions.push("Уточнить зависимый процесс и последствия отказа.");
    if (!item.work) questions.push("Согласовать перечень работ по позиции.");
    if (item.fallback === "unknown") questions.push("Выяснить, есть ли обход и проверялся ли он.");
    return {
      title: assetTitle(item),
      zone: critical ? "Критичный контур" : item.severity === "degraded" ? "Обычный контур" : "Уточнить критичность",
      group: group?.name || "Группа уточняется",
      measures,
      questions,
      statuses,
      item,
    };
  }

  function requirementText(requirement, target) {
    if (requirement.choices) return target.value;
    return requirement.id === "dataLoss"
      ? `до ${target.value} ${requirement.unit} данных`
      : `до ${target.value} ${requirement.unit}`;
  }

  function summarizeCoverage(assets, targets, option, sources) {
    const statuses = [...assets.map((item) => item.statuses[option]), ...targets.map((target) => target.statuses[option])];
    if (statuses.includes("gap")) return "gap";
    if (!assets.length || !targets.length || statuses.includes("pending") || !sources[option] ||
        assets.some(({ item }) => !item.family || !item.process || !item.impact || !item.work || item.severity === "unknown")) return "pending";
    return "covered";
  }

  function modelCosts(economy) {
    const { months, downtimeRate, options } = economy;
    const validPeriod = Number.isSafeInteger(months) && months >= 1 && months <= 120;
    const validRate = downtimeRate === null || (Number.isSafeInteger(downtimeRate) && downtimeRate >= 0);
    if (!validPeriod || !validRate) return { error: "Укажите период целым положительным числом и потери целым числом рублей." };
    if (options.some(({ contract, operations, oneTime, repairs }) =>
      [contract, operations, oneTime, repairs].some((value) => value === null))) return {};
    if (options.some(({ contract, operations, oneTime, repairs, downtimeHours }) =>
      [contract, operations, oneTime, repairs].some((value) => !Number.isSafeInteger(value) || value < 0) ||
      (downtimeHours !== null && (!Number.isFinite(downtimeHours) || downtimeHours < 0 || downtimeHours > months * 31 * 24)))) {
      return { error: "Проверьте суммы и часы. Простой одного процесса не может превышать длительность периода." };
    }
    try {
      const result = advisory.compareTco(months, options, downtimeRate);
      const [current, target] = result.estimates;
      const improvement = current.total === null || target.total === null ? null : current.total - target.total;
      return { ...result, improvement };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { error: error.message };
    }
  }

  function decision(coverage, costs, economy, sources) {
    if (coverage.every((status) => status === "gap")) {
      return { title: "Нужны другие условия поддержки", next: "Оба варианта имеют разрывы. Уточните условия у исполнителей и повторите сравнение.", tone: "warning" };
    }
    const evidence = economy.likeForLike && Boolean(economy.rateSource) && Boolean(economy.downtimeScope) && sources.every(Boolean) &&
      economy.options.every(({ downtimeSource }) => Boolean(downtimeSource));
    if (!evidence || costs.improvement == null) {
      return {
        title: "Решение требует проверки исходных данных",
        next: "Заполните затраты и источники, проверьте сопоставимость и оценку простоя. Разрывы в условиях поддержки разберите до выбора.",
        tone: "warning",
      };
    }
    if (costs.improvement === 0) {
      const candidate = coverage.indexOf("covered");
      if (candidate !== -1 && coverage[1 - candidate] !== "covered") return {
        title: `Выбрать «${optionNames[candidate]}» по условиям поддержки`,
        next: "По введённым оценкам итоговые затраты равны. Только у этого варианта отмечено соответствие условиям.", tone: "positive",
      };
      return { title: "По оценке затраты равны", next: "Используйте матрицу покрытия, чтобы решить, какой вариант лучше подходит бизнесу.", tone: "neutral" };
    }

    const cheaper = Number(costs.improvement > 0);
    const other = 1 - cheaper;
    if (coverage[cheaper] === "covered") {
      return { title: `Выбрать «${optionNames[cheaper]}» по введённым данным`,
        next: "Сверьте источники и перенесите в договор перечень систем, сроки реакции, выезда и восстановления, которые согласованы.",
        tone: "positive" };
    }
    if (coverage[cheaper] === "gap") {
      return {
        title: `У «${optionNames[cheaper]}» ниже расчётные затраты, но есть обязательный разрыв`,
        next: coverage[other] === "covered"
          ? `Сравните доплату за «${optionNames[other]}» с ценой устранения разрыва. Этот вариант проходит сверку условий.`
          : `Запросите условия по «${optionNames[other]}» или переработайте объём работ.`,
        tone: "warning",
      };
    }
    return {
      title: `Проверить «${optionNames[cheaper]}» в первую очередь`,
      next: "Этот вариант дешевле по расчёту. Сверьте отмеченные пункты с исполнителем и проверьте допущение о простое.",
      tone: "neutral",
    };
  }

  function buildProposal(data) {
    const assets = data.items.map((item) => planAsset(item, item.statuses));
    const targets = requirements.flatMap((requirement) => {
      const target = data.targets[requirement.id];
      return !target || target.value === "" || target.value === null
        ? []
        : [{ name: requirement.name, value: requirementText(requirement, target), statuses: target.statuses }];
    });
    const missingSchedule = data.targets.window?.value === "Смешанный график" && !data.scopeNote;
    const coverage = optionNames.map((_, option) => {
      const status = summarizeCoverage(assets, targets, option, data.sources);
      return status === "covered" && missingSchedule ? "pending" : status;
    });
    const costs = modelCosts(data.economy);
    return { assets, targets, coverage, costs, decision: decision(coverage, costs, data.economy, data.sources) };
  }

  const model = { assetTitle, buildProposal, coverageLabels, optionNames, requirements, severityLabels };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  else root.ServicePilotProposal = model;
})(globalThis);
