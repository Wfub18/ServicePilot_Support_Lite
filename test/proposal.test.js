const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildProposal, assetTitle } = require("../public/proposal-model");
const { knowledge } = require("../public/advisory");

function scenario() {
  return {
    items: [{
      family: "storage", vendor: "HPE", model: "3PAR 8400", quantity: 2, location: "Москва",
      process: "Отгрузка", impact: "Останавливается отгрузка", work: "Мониторинг и замена дисков", fallback: "untested", contract: "expired",
      severity: "stop", statuses: ["gap", "pending"],
    }],
    targets: {
      window: { value: "24/7", statuses: ["gap", "covered"] },
      reaction: { excluded: true },
      arrival: { value: 4, statuses: ["pending", "pending"] },
      recovery: { value: 8, statuses: ["gap", "pending"] },
      dataLoss: { value: 0, statuses: ["gap", "covered"] },
    },
    scopeNote: "",
    sources: ["Текущий договор", "Предварительная смета"],
    variants: [{ name: "Текущая схема", type: "contract" }, { name: "Целевая поддержка", type: "contract" }],
    economy: {
      months: 12, downtimeRate: 15000, rateSource: "Оценка операционной команды",
      downtimeScope: "Отгрузка", likeForLike: true,
      options: [
        { contract: 60000, operations: 30000, oneTime: 0, repairs: 120000, downtimeHours: 30, downtimeSource: "Журнал инцидентов" },
        { contract: 80000, operations: 35000, oneTime: 60000, repairs: 50000, downtimeHours: 8, downtimeSource: "Учебное допущение" },
      ],
    },
  };
}

test("builds an asset-specific proposal and separates arrival, recovery and zero RPO", () => {
  const proposal = buildProposal(scenario());
  assert.equal(proposal.assets[0].title, "HPE 3PAR 8400");
  assert.equal(proposal.assets[0].zone, "Критичный контур");
  assert.match(proposal.assets[0].measures.join(" "), /совместимых дисков и контроллеров.*пробное переключение.*доступность деталей/);
  assert.deepEqual(proposal.targets.map(({ name, value }) => [name, value]), [
    ["График", "24/7"], ["Прибытие инженера", "до 4 ч"],
    ["Восстановление сервиса (RTO)", "до 8 ч"], ["Допустимая потеря данных (RPO)", "до 0 ч данных"],
  ]);
  assert.equal(new Set(knowledge.equipment.map(({ id }) => id)).size, 13);
  assert.equal(assetTitle({ family: "retail" }), "Кассы, POS и складские терминалы");
});

test("shows the economics and asks to validate the lower-cost scenario if coverage is pending", () => {
  const { costs, coverage, decision } = buildProposal(scenario());
  assert.deepEqual(coverage, ["gap", "pending"]);
  assert.deepEqual(costs.estimates, [
    { direct: 1200000, downtime: 450000, total: 1650000 },
    { direct: 1490000, downtime: 120000, total: 1610000 },
  ]);
  assert.equal(costs.improvement, 40000);
  assert.equal(costs.breakEvenHours, 290000 / 15000);
  assert.match(decision.title, /Сначала проверьте «Целевая поддержка»/);
});

test("changing downtime reverses the economic result without recommending a scheme with a gap", () => {
  const data = scenario();
  data.economy.options[1].downtimeHours = 18;
  const { costs, decision } = buildProposal(data);
  assert.equal(costs.improvement, -110000);
  assert.match(decision.title, /Сначала проверьте «Целевая поддержка»/);
  assert.equal(decision.candidate, 1);
  assert.equal(decision.benchmark, 0);
});

test("requires documented and comparable data for selection", () => {
  const data = scenario();
  data.items[0].statuses[1] = "covered";
  for (const target of Object.values(data.targets)) {
    if (!target.excluded) target.statuses[1] = "covered";
  }
  assert.match(buildProposal(data).decision.title, /^Рекомендуется «Целевая поддержка»/);
  data.economy.likeForLike = false;
  assert.match(buildProposal(data).decision.title, /проверки исходных данных/);
  data.economy.likeForLike = true;
  data.targets.window.value = "Смешанный график";
  assert.equal(buildProposal(data).coverage[1], "pending");
  data.scopeNote = "Склад 24/7, офис в рабочее время.";
  assert.equal(buildProposal(data).coverage[1], "covered");
  data.economy.downtimeScope = "";
  assert.match(buildProposal(data).decision.title, /проверки исходных данных/);
});

test("required monitoring must be covered before recommending a variant, including old drafts without its statuses", () => {
  const data = scenario();
  data.monitoring = "required";
  data.monitoringDetails = "Круглосуточный мониторинг СХД";
  data.items[0].statuses[1] = "covered";
  for (const target of Object.values(data.targets)) {
    if (!target.excluded) target.statuses[1] = "covered";
  }
  let proposal = buildProposal(data);
  assert.equal(proposal.coverage[1], "pending");
  assert.equal(proposal.decision.choice, undefined);
  assert.deepEqual(proposal.targets.at(-1), {
    name: "Мониторинг", value: data.monitoringDetails, statuses: ["pending", "pending"],
  });
  data.monitoringStatuses = ["gap", "gap"];
  assert.deepEqual(buildProposal(data).coverage, ["gap", "gap"]);
  data.monitoringStatuses[1] = "covered";
  assert.equal(buildProposal(data).decision.choice, 1);
  data.monitoring = "optional";
  data.monitoringStatuses[1] = "gap";
  proposal = buildProposal(data);
  assert.equal(proposal.decision.choice, 1);
  assert.equal(proposal.targets.some(({ name }) => name === "Мониторинг"), false);
});

test("unknown and zero are different, incomplete and implausible inputs cannot produce a total", () => {
  const data = scenario();
  data.economy.downtimeRate = null;
  let costs = buildProposal(data).costs;
  assert.equal(costs.estimates[0].direct, 1200000);
  assert.equal(costs.estimates[0].total, null);
  assert.equal(costs.breakEvenHours, null);
  data.economy.downtimeRate = 0;
  costs = buildProposal(data).costs;
  assert.equal(costs.estimates[0].total, 1200000);
  data.economy.options[0].contract = null;
  assert.equal(buildProposal(data).costs.estimates, undefined);
  data.economy.options[0].contract = 0;
  data.economy.options[0].downtimeHours = 10000;
  assert.match(buildProposal(data).costs.error, /длительность/);
});


test("ranks four support models by total cost after checking SLA", () => {
  const data = scenario();
  const types = ["contract", "hybrid", "internal", "outsourcing"];
  data.variants = types.map((type) => ({ type }));
  data.sources = types.map(() => "Учебная смета");
  data.items[0].statuses = ["covered", "covered", "covered", "covered"];
  for (const [name, target] of Object.entries(data.targets)) {
    if (!target.excluded) target.statuses = ["covered", "covered", name === "recovery" ? "gap" : "covered", "covered"];
  }
  data.economy.options = [
    { contract: 85000, operations: 10000, oneTime: 0, repairs: 60000, downtimeHours: 8 },
    { contract: 0, operations: 50000, oneTime: 250000, repairs: 50000, downtimeHours: 14 },
    { contract: 0, operations: 45000, oneTime: 150000, repairs: 50000, downtimeHours: 22 },
    { contract: 100000, operations: 10000, oneTime: 35000, repairs: 0, downtimeHours: 6 },
  ].map((option) => ({ ...option, downtimeSource: "Учебная оценка" }));
  let result = buildProposal(data);
  assert.deepEqual(result.costs.estimates.map(({ total }) => total), [1320000, 1110000, 1070000, 1445000]);
  assert.deepEqual(result.coverage, ["covered", "covered", "gap", "covered"]);
  assert.match(result.decision.title, /Рекомендуется «Гибридная поддержка»/);
  assert.equal(result.decision.benchmark, 0);
  assert.deepEqual(result.decision.caveats, [{ index: 2, name: "Поддержка своими силами", status: "gap" }]);
  data.economy.options[1].downtimeHours = 30;
  result = buildProposal(data);
  assert.match(result.decision.title, /Рекомендуется «Сервисный контракт»/);
  assert.equal(result.decision.benchmark, 1);
  assert.equal(result.costs.estimates[1].total - result.costs.estimates[0].total, 30000);
  data.targets.arrival.value = null;
  result = buildProposal(data);
  assert.equal(result.decision.choice, undefined);
  assert.deepEqual(result.unspecified, ["Прибытие инженера"]);
  data.targets.arrival.excluded = true;
  result = buildProposal(data);
  assert.equal(result.decision.choice, 0);
  assert.ok(result.excluded.includes("Прибытие инженера"));
  data.variants[0].type = "";
  data.variants[1].type = "";
  data.variants[3].type = "";
  assert.equal(buildProposal(data).decision.choice, undefined);
});
