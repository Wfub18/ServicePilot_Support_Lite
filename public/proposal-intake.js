(function (root) {
  const limits = {
    customer: 160, scopeNote: 1200, monitoringDetails: 400, vendor: 100, model: 160, location: 160,
    process: 200, impact: 600, work: 600, name: 100, organization: 500,
    source: 400, downtimeScope: 200, rateSource: 400, downtimeSource: 400,
  };
  const labels = {
    customer: "Заказчик или проект", scopeNote: "Примечание к покрытию",
    monitoring: "Мониторинг", monitoringDetails: "Объём мониторинга",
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
    type: ["internal", "hybrid", "contract", "outsourcing", "baseline"],
    monitoring: ["required", "optional", "none"],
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

  function normalizeEvidence(text) {
    return text.toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ").trim();
  }

  function userStatements(messages) {
    return messages.filter(({ role }) => role === "user").flatMap(({ content }) =>
      content.split(/(?<=[.!?;])\s+|\n+/).map((text) => text.trim())
        .filter((text) => text && !text.endsWith("?")));
  }

  function normalizedCustomer(text) {
    return normalizeEvidence(text).replace(/[«»“”"]/g, "")
      .replace(/^(?:ооо|ао|пао|ип)\s+/, "").trim();
  }

  function isNamedCustomer(name, statements) {
    const expected = normalizedCustomer(name);
    if (!expected) return false;
    const label = /(?:^|[,;]\s*)(?:заказчик|название (?:заказчика|проекта)|проект|наша компания|мы из компании|мы(?=\s*[—–:-]))\s*(?:[—–:-]\s*|(?:это|называется)\s+)?/iu;
    return statements.some((text) => {
      const match = label.exec(text);
      if (!match) return false;
      const stated = normalizedCustomer(text.slice(match.index + match[0].length));
      return stated.startsWith(expected) && !/^[\p{L}\p{N}-]/u.test(stated.slice(expected.length));
    });
  }

  function singleStatedSite(statements, { model }) {
    const statedLabel = /^(?:площадка|место размещения)\s*[—–:-]\s*([^.!?;]+)/iu;
    const physicalSite = /^(?:(?:оборудование|СХД|серверы)\s+(?:(?:находится|находятся|размещены|стоят)\s+)?)?((?:на|в)\s+(?:[\p{L}\d-]+\s+){0,3}?(?:складе|офисе|цоде?|магазине|филиале|площадке|центре обработки данных))(?=\s|[,.!?:;]|$)/iu;
    const locations = statements.map((text) => {
      const match = statedLabel.exec(text) || (model && normalizeEvidence(text).includes(normalizeEvidence(model))
        ? physicalSite.exec(text) : null);
      return match?.[1]?.trim();
    }).filter(Boolean);
    return new Set(locations.map(normalizeEvidence)).size === 1 ? locations.at(-1).slice(0, limits.location) : undefined;
  }

  function reserveStatus(text) {
    const value = normalizeEvidence(text);
    const reserve = /резерв|обход|переключ|подмен|втор(?:ой|ого|ым) массив/;
    if (!reserve.test(value)) return null;
    const uncertain = /неизвестно|не знаем|не уверен|возможно|наверное|планиру|надо выяснить|нужно выяснить|нет (?:данных|сведений|информации|подтверждения)|(?:^|\s)если\s/;
    const absent = /(?:резерв|обход|подмен|второго массив)[^,.!?;]{0,40}(?:(?<![а-я])нет(?![а-я])|отсутству|не предусмотрен)|(?:(?<![а-я])нет(?![а-я])|отсутствует)[^,.!?;]{0,32}(?:резерв|обход|подмен|второго массив)/;
    const untested = /не\s+(?:провер(?:ял|или|ен)|тестировал|тестирова|испытыва|протестирован)|непроверенн/;
    const tested = /(?:проверили|проверяли|проверен[аоы]?|тестировали|протестировали|протестирован[аоы]?|испытали|успешно переключились)(?![а-я])/;
    if (uncertain.test(value)) return "unknown";
    if (absent.test(value)) return "none";
    if (untested.test(value)) return "untested";
    if (tested.test(value)) return "tested";
    return null;
  }

  function processFromOutage(text) {
    const event = /останавлива(?:ется|ются)|останов(?:ится|ятся)|прерыва(?:ется|ются)|блокиру(?:ется|ются)|переста(?:ет|ют|нет|нут) работать/i;
    const cause = /(?:при|в случае|из-за)\s+(?:отказ|сбо|выход из строя|авари)|если[^,.!?:;]{0,65}(?:откажет|выйдет из строя)/i;
    const plain = text.replaceAll("ё", "е");
    const match = event.exec(plain);
    if (!match) return null;
    const before = text.slice(0, match.index).trim();
    const after = text.slice(match.index + match[0].length).replace(/^[,.!?:;—()\s]+/u, "").trim();
    if (/(?:^|\s)не$/i.test(before)) return null;
    const endCause = cause.exec(after.replaceAll("ё", "е"));
    const candidate = cause.test(before) ? after || before.split(",").slice(1).join(",").trim() : endCause ? before : "";
    const name = candidate.split(/[,.!?:;—()]/, 1)[0].trim();
    if (!/^[\p{L}][\p{L}\d -]{1,89}$/u.test(name) ||
        /^(?:не\s|(?:все|это|работа|процесс|сервис|система|оборудование)$)/i.test(normalizeEvidence(name))) return null;
    return { name, text };
  }

  function groundAsset(raw, system, statements, outages, onlySystem) {
    if (system.fallback) {
      const evidence = typeof raw.fallbackEvidence === "string" ? normalizeEvidence(raw.fallbackEvidence) : "";
      const matches = evidence && statements.some((text) =>
        normalizeEvidence(text).includes(evidence) && reserveStatus(text) === system.fallback);
      const latestStatus = onlySystem ? statements.map(reserveStatus).findLast(Boolean) : null;
      if (!matches || reserveStatus(evidence) !== system.fallback || (latestStatus && latestStatus !== system.fallback)) {
        delete system.fallback;
      }
    }
    if (!system.process) {
      const impact = system.impact ? normalizeEvidence(system.impact) : "";
      const related = onlySystem ? outages : outages.filter(({ name }) => impact.includes(normalizeEvidence(name)));
      const names = new Set(related.map(({ name }) => normalizeEvidence(name)));
      if (names.size === 1) {
        const { name, text } = related.at(-1);
        system.process = name;
        system.impact ||= text.slice(0, limits.impact);
      }
    }
    return system;
  }

  const equipmentFamilies = new Set(["workplace", "compute", "storage", "network", "power", "retail", "facilities"]);
  const processContextFamilies = new Set(["", "database", "cloud", "other"]);
  const standaloneWork = /прикладн[а-я]+\s+сопровожден|отдельн[а-я]+\s+(?:сопровожден|поддержк)|сопровожден[а-я]*\s+самого\s+приложен/iu;

  function nameWords(text) {
    return normalizeEvidence(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  function mentionsProcess(text, name) {
    const words = ` ${nameWords(text)} `;
    const key = nameWords(name);
    return key && ["", "а", "у", "ом", "е"].some((ending) => words.includes(` ${key}${ending} `));
  }

  function isProcessContextRow(system, name) {
    const key = nameWords(name);
    return Boolean(key && processContextFamilies.has(system.family || "") &&
      !system.vendor && !system.quantity && !system.location &&
      (!system.model || nameWords(system.model) === key) &&
      (nameWords(system.process || "") === key || (system.model && nameWords(system.model) === key)));
  }

  function groupBusinessDependencies(systems, value, statements) {
    const scope = systems.filter(({ family }) => equipmentFamilies.has(family));
    if (!scope.length) return { systems };
    const namedProcess = /^(?:критичн[а-я]+\s+(?:бизнес[- ]?)?(?:система|процесс|сервис)|зависимый процесс|бизнес[- ](?:система|процесс))\s*(?:[-–—:]\s*)?([^,.!?:;]{2,100})/iu;
    const statedNames = statements.map((text) => namedProcess.exec(text)?.[1]?.trim()).filter(Boolean);
    const modelName = valueOf("process", value.businessProcess);
    const sources = [...statedNames, modelName, ...systems.map(({ process }) => process)].filter(Boolean);
    const names = new Map(sources.filter((name) => statements.some((text) => mentionsProcess(text, name)))
      .map((name) => [nameWords(name), name]));
    const separateWork = [...names.values()].filter((name) =>
      statements.some((text) => standaloneWork.test(text) && mentionsProcess(text, name)));
    const references = [...names.values()].filter((name) => !separateWork.includes(name));
    const contextNames = [...statedNames, modelName, ...references.filter((name) =>
      systems.some((system) => isProcessContextRow(system, name)))].filter(Boolean).map(nameWords);
    if (!contextNames.some((name) => names.has(name))) return { systems };
    const processConflict = names.size !== 1 || systems.some(({ process }) => process && !names.has(nameWords(process))) ||
      statements.some((text) => /разные процессы|не связан[а-я]* с|оборудование для других|к нему не относятся|к ним не относятся/iu.test(text));
    const commonProcess = processConflict ? undefined : names.values().next().value;
    const assets = systems.filter((system) => !references.some((name) => isProcessContextRow(system, name)));
    if (commonProcess) {
      for (const asset of scope) asset.process ||= commonProcess;
    }
    return {
      systems: assets, references, commonProcess,
      clarifyProcess: !commonProcess && assets.length < systems.length && scope.some((asset) => !asset.process),
    };
  }

  function parseProposalIntake(raw, messages = [], { maxSystems = 8 } = {}) {
    const value = typeof raw === "string" ? JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i, "")
      .replace(/\s*\x60{3}$/, "")) : raw;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid proposal data");
    const statements = userStatements(messages);
    const outages = statements.map(processFromOutage).filter(Boolean);
    const candidates = (Array.isArray(value.systems) ? value.systems : []).slice(0, maxSystems);
    const systems = candidates.map((source) => {
      const system = fields(source, ["family", "vendor", "model", "quantity", "location", "process", "impact", "severity", "fallback", "contract", "work"]);
      if (system.family || system.model || system.process || system.impact) {
        return groundAsset(source, system, statements, outages, candidates.length === 1);
      }
      return null;
    }).filter(Boolean);
    const info = fields(value, ["customer", "scopeNote", "monitoring", "monitoringDetails"]);
    if (info.customer && !isNamedCustomer(info.customer, statements)) delete info.customer;
    if (systems.length === 1 && !systems[0].location) {
      const location = singleStatedSite(statements, systems[0]);
      if (location) systems[0].location = location;
    }
    const grouped = groupBusinessDependencies(systems, value, statements);
    const variants = (Array.isArray(value.variants) ? value.variants : []).slice(0, 4).map((variant) => ({
      ...fields(variant, ["name", "type", "organization", "source"]),
      costs: fields(variant?.costs, Object.keys(costs), true),
    })).filter(({ name, type }) => name || type);
    const questions = (Array.isArray(value.questions) ? value.questions : []).slice(0, 8)
      .filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim().slice(0, 300));
    if (grouped.clarifyProcess) questions.unshift("Какие бизнес-процессы зависят от каждой группы оборудования?");
    return {
      info,
      systems: grouped.systems,
      ...(grouped.references?.length ? { processReferences: grouped.references } : {}),
      ...(grouped.commonProcess ? { commonProcess: grouped.commonProcess } : {}),
      sla: fields(value.sla, ["window", "reaction", "arrival", "recovery", "dataLoss"]),
      economy: fields(value.economy, ["months", "downtimeRate", "downtimeScope", "rateSource"]),
      variants,
      questions: [...new Set(questions)].slice(0, 8),
    };
  }

  const result = { parseProposalIntake, labels, costs, isProcessContextRow };
  if (typeof module !== "undefined" && module.exports) module.exports = result;
  else root.ServicePilotIntake = result;
})(globalThis);
