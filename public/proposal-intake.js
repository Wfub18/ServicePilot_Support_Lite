(function (root) {
  const limits = {
    customer: 160, scopeNote: 1200, vendor: 100, model: 160, location: 160,
    process: 200, impact: 600, work: 600, name: 100, organization: 500,
    source: 400, downtimeScope: 200, rateSource: 400, downtimeSource: 400,
  };
  const labels = {
    customer: "Заказчик или проект", scopeNote: "Примечание к покрытию",
    family: "Тип системы", vendor: "Производитель", model: "Модель", quantity: "Количество", location: "Площадка",
    process: "Зависимый процесс", impact: "Последствия отказа и обход", severity: "Влияние отказа",
    fallback: "Резерв или обход", contract: "Гарантия или контракт", work: "Какие работы нужны",
    window: "График", reaction: "Реакция P1, мин", arrival: "Прибытие, ч", recovery: "Восстановление (RTO), ч",
    dataLoss: "Допустимая потеря данных (RPO), ч", months: "Период, мес.", downtimeRate: "Потери за час, ₽",
    downtimeScope: "Какой процесс оцениваем", rateSource: "Основание стоимости часа", name: "Название варианта",
    type: "Модель поддержки", organization: "Как организована поддержка", source: "Источник условий и цены",
    operations: "Внутренняя эксплуатация, ₽/мес.", oneTime: "Внедрение и закупки, ₽",
    repairs: "Ремонт, детали и выезды, ₽", downtimeHours: "Простой за период, ч", downtimeSource: "Основание оценки простоя",
  };
  const selections = {
    family: ["workplace", "compute", "storage", "network", "backup", "power", "cloud", "security", "retail", "communications", "database", "facilities", "other"],
    severity: ["stop", "degraded"],
    fallback: ["tested", "untested", "none"],
    contract: ["active", "ending", "expired"],
    type: ["internal", "hybrid", "contract", "outsourcing"],
    window: ["Рабочие часы", "Расширенные часы", "24/7", "Смешанный график"],
  };
  const costs = { contract: "Договоры и подписки, ₽/мес.", operations: labels.operations,
    oneTime: labels.oneTime, repairs: labels.repairs, downtimeHours: labels.downtimeHours, downtimeSource: labels.downtimeSource };
  const allowedNumber = {
    quantity: [1, 1000000, true], months: [1, 120, true],
    downtimeRate: [0, Number.MAX_SAFE_INTEGER, true],
    reaction: [0.01, 525600], arrival: [0.01, 8760], recovery: [0.01, 8760], dataLoss: [0, 8760],
    downtimeHours: [0, 120 * 31 * 24],
  };

  function valueOf(key, value, isCost = false) {
    if (isCost && key !== "downtimeHours" && key !== "downtimeSource") {
      return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    }
    if (Object.hasOwn(limits, key)) {
      return typeof value === "string" && value.trim() ? value.trim().slice(0, limits[key]) : undefined;
    }
    if (Object.hasOwn(selections, key)) return selections[key].includes(value) ? value : undefined;
    const [min, max, integer] = allowedNumber[key];
    return Number.isFinite(value) && value >= min && value <= max &&
      (!integer || Number.isInteger(value)) ? value : undefined;
  }

  function fields(source, keys, isCost) {
    if (!source || typeof source !== "object" || Array.isArray(source)) return {};
    return Object.fromEntries(keys.flatMap((key) => {
      const value = valueOf(key, source[key], isCost);
      return value === undefined ? [] : [[key, value]];
    }));
  }

  function parseProposalIntake(raw) {
    const value = typeof raw === "string" ? JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i, "")
      .replace(/\s*\x60{3}$/, "")) : raw;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid proposal data");
    const systems = (Array.isArray(value.systems) ? value.systems : []).slice(0, 8).map((system) =>
      fields(system, ["family", "vendor", "model", "quantity", "location", "process", "impact", "severity", "fallback", "contract", "work"]))
      .filter((system) => system.family || system.model || system.process || system.impact);
    const variants = (Array.isArray(value.variants) ? value.variants : []).slice(0, 4).map((variant) => ({
      ...fields(variant, ["name", "type", "organization", "source"]),
      costs: fields(variant?.costs, Object.keys(costs), true),
    })).filter(({ name, type }) => name || type);
    const questions = (Array.isArray(value.questions) ? value.questions : []).slice(0, 8)
      .filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim().slice(0, 300));
    return {
      info: fields(value, ["customer", "scopeNote"]),
      systems,
      sla: fields(value.sla, ["window", "reaction", "arrival", "recovery", "dataLoss"]),
      economy: fields(value.economy, ["months", "downtimeRate", "downtimeScope", "rateSource"]),
      variants,
      questions: [...new Set(questions)],
    };
  }

  const result = { parseProposalIntake, labels, costs };
  if (typeof module !== "undefined" && module.exports) module.exports = result;
  else root.ServicePilotIntake = result;
})(globalThis);
