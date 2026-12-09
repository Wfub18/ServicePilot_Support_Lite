(function (root) {
  const advisory = typeof module === "undefined"
    ? root.ServicePilotAdvisory
    : require("./advisory");

  const optionNames = ["Текущая схема", "Целевая поддержка", "Вариант 3", "Вариант 4"];
  const supportTypes = {
    internal: "Поддержка своими силами",
    hybrid: "Гибридная поддержка",
    contract: "Сервисный контракт",
    outsourcing: "Полный аутсорсинг",
    baseline: "Без требуемого SLA",
  };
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
      if (options.length === 2) {
        const comparison = advisory.compareTco(months, options, downtimeRate);
        const [current, target] = comparison.estimates;
        const improvement = current.total === null || target.total === null ? null : current.total - target.total;
        return { ...comparison, improvement };
      }
      return { estimates: options.map((option) => advisory.calculateTco(months, option, downtimeRate)) };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { error: error.message };
    }
  }

  function decision(coverage, costs, comparable, variants) {
    const named = (index) => `«${variants[index].name}»`;
    if (coverage.every((status) => status === "gap")) {
      return { title: "Нужны другие условия поддержки", next: "Во всех вариантах есть разрывы. Согласуйте обязательные условия и повторите сравнение.", tone: "warning" };
    }
    if (!comparable || !costs.estimates || costs.estimates.some(({ total }) => total === null)) {
      return {
        title: "Решение требует проверки исходных данных",
        next: "Проверьте сопоставимость, затраты и основания оценки простоя. Разрывы в условиях поддержки разберите до выбора.",
        tone: "warning",
      };
    }
    const ranked = costs.estimates.map(({ total }, index) => ({ total, index }))
      .sort((a, b) => a.total - b.total);
    const qualified = ranked.filter(({ index }) => coverage[index] === "covered");
    if (qualified.length === 0) {
      const { index } = ranked.find((option) => coverage[option.index] === "pending");
      return {
        title: `Сначала проверьте ${named(index)}`,
        next: "Это самый дешёвый из вариантов, которые ещё могут пройти сверку. Подтвердите открытые условия и прогноз простоя.",
        tone: "neutral", candidate: index,
        benchmark: ranked.find((option) => option.index !== index).index,
      };
    }
    const [best, second] = qualified;
    if (second && best.total === second.total) {
      const tied = qualified.filter(({ total }) => total === best.total).map(({ index }) => named(index));
      return {
        title: "Несколько вариантов подходят по SLA и стоят одинаково",
        next: `По введённым данным равны ${tied.join(", ")}. Проверьте условия исполнения и источники затрат перед выбором.`,
        tone: "neutral", candidate: best.index, benchmark: second.index,
      };
    }
    const choice = best.index;
    const excludedCheaper = ranked.filter(({ total, index }) => total < best.total && coverage[index] !== "covered");
    const caveats = excludedCheaper.map(({ index }) => ({
      index, name: variants[index].name, status: coverage[index],
    }));
    return {
      title: `Рекомендуется ${named(choice)}`,
      next: "Закрепите перечень систем, сроки и зоны ответственности в договоре или внутреннем регламенте.",
      tone: "positive", choice, caveats,
      benchmark: second?.index ?? ranked.find(({ index }) => index !== choice).index,
    };
  }

  function buildProposal(data) {
    const assets = data.items.map((item) => planAsset(item, item.statuses));
    const variants = data.economy.options.map((_, index) => {
      const info = data.variants?.[index];
      return {
        name: info?.name || supportTypes[info?.type] || optionNames[index],
        type: supportTypes[info?.type] || "",
        organization: info?.organization || "",
      };
    });
    const unspecified = [];
    const excluded = [];
    const targets = [];
    for (const requirement of requirements) {
      const target = data.targets[requirement.id];
      if (target?.excluded) excluded.push(requirement.name);
      else if (target?.value == null || target.value === "") unspecified.push(requirement.name);
      else targets.push({ name: requirement.name, value: requirementText(requirement, target), statuses: target.statuses });
    }
    if (data.monitoring === "required") {
      targets.push({ name: "Мониторинг", value: data.monitoringDetails || "обязателен",
        statuses: data.monitoringStatuses ?? variants.map(() => "pending") });
    }
    const missingSchedule = !data.targets.window?.excluded && data.targets.window?.value === "Смешанный график" && !data.scopeNote;
    const coverage = variants.map((_, option) => {
      if (data.variants?.[option]?.type === "baseline") return "gap";
      const status = summarizeCoverage(assets, targets, option, data.sources);
      return status === "covered" && (missingSchedule || unspecified.length || !variants[option].type) ? "pending" : status;
    });
    const costs = modelCosts(data.economy);
    const { economy, sources } = data;
    const comparable = economy.likeForLike && Boolean(economy.rateSource) && Boolean(economy.downtimeScope) &&
      sources.every(Boolean) && economy.options.every(({ downtimeSource }) => Boolean(downtimeSource));
    return {
      assets, targets, unspecified, excluded, coverage, costs, variants, comparable,
      decision: decision(coverage, costs, comparable, variants),
    };
  }

  const model = { assetTitle, buildProposal, coverageLabels, optionNames, requirements, severityLabels, supportTypes };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  else root.ServicePilotProposal = model;
})(globalThis);
