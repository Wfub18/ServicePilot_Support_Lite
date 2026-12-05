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
      arrival: { value: 4, statuses: ["pending", "pending"] },
      recovery: { value: 8, statuses: ["gap", "pending"] },
      dataLoss: { value: 0, statuses: ["gap", "covered"] },
    },
    scopeNote: "",
    sources: ["Текущий договор", "Предварительная смета"],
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
  assert.match(decision.title, /Проверить «Целевая поддержка»/);
});

test("changing downtime reverses the economic result without recommending a scheme with a gap", () => {
  const data = scenario();
  data.economy.options[1].downtimeHours = 18;
  const { costs, decision } = buildProposal(data);
  assert.equal(costs.improvement, -110000);
  assert.match(decision.title, /«Текущая схема» ниже расчётные затраты, но есть обязательный разрыв/);
  assert.equal(decision.tone, "warning");
});

test("requires documented and comparable data for selection", () => {
  const data = scenario();
  data.items[0].statuses[1] = "covered";
  for (const target of Object.values(data.targets)) target.statuses[1] = "covered";
  assert.match(buildProposal(data).decision.title, /^Выбрать «Целевая поддержка»/);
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
