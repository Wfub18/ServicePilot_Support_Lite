const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseProposalIntake } = require("../public/proposal-intake");

const model = { family: "storage", vendor: "HPE", model: "3PAR 8400" };
const input = "На основном складе две СХД HPE 3PAR 8400. При отказе останавливается отгрузка. Реакция на критический инцидент нужна за 30 минут, восстановление — за 4 часа. Срок выезда пока неизвестен.";
const user = (content) => ({ role: "user", content });
const assistant = (content) => ({ role: "assistant", content });

test("recovers the explicit business process and drops the unsupported fallback from the live reproduction", () => {
  const result = parseProposalIntake({
    systems: [{ ...model, quantity: 2, impact: "Остановка отгрузки при отказе СХД", fallback: "untested" }],
    sla: { reaction: 30, recovery: 4 },
    questions: ["Какой срок выезда?"],
  }, [user(input)]);
  assert.deepEqual(result.systems, [{
    ...model, quantity: 2, process: "отгрузка", impact: "Остановка отгрузки при отказе СХД", location: "На основном складе",
  }]);
  assert.deepEqual(result.sla, { reaction: 30, recovery: 4 });
  assert.deepEqual(result.questions, ["Какой срок выезда?"]);
});

test("supports both directions of explicit dependency and leaves ambiguous or negated statements alone", () => {
  for (const [statement, expected] of [
    ["Обработка платежей останавливается при отказе массива.", "Обработка платежей"],
    ["При сбое массива, сборка заказов останавливается.", "сборка заказов"],
    ["Если СХД выйдет из строя, блокируется оформление заявок.", "оформление заявок"],
    ["Отгрузка не останавливается при отказе.", undefined],
    ["При отказе останавливается не отгрузка, а диспетчеризация.", undefined],
    ["При отказе останавливается отгрузка. При сбое блокируется прием платежей.", undefined],
  ]) {
    const { systems } = parseProposalIntake({ systems: [model] }, [user(statement)]);
    assert.equal(systems[0].process, expected, statement);
    if (expected) assert.equal(systems[0].impact, statement);
  }
  const { systems } = parseProposalIntake({ systems: [
    { ...model, impact: "При отказе останавливается отгрузка" }, { family: "network", model: "Cisco 9300" },
  ] }, [user(input)]);
  assert.equal(systems[0].process, "отгрузка");
  assert.equal(systems[1].process, undefined);
});

test("only keeps fallback statuses with matching verbatim user evidence", () => {
  for (const [status, content] of [
    ["tested", "Переключение на второй массив проверили."],
    ["untested", "Резервный массив есть, переключение не проверяли."],
    ["none", "Резервного массива нет."],
  ]) {
    const raw = { systems: [{ ...model, fallback: status, fallbackEvidence: content }] };
    assert.equal(parseProposalIntake(raw, [user(input), user(content)]).systems[0].fallback, status);
    assert.equal(parseProposalIntake(raw, [user(input), assistant(content)]).systems[0].fallback, undefined);
    assert.equal(parseProposalIntake(raw, [user(input), user(content.replace(/\.$/, "?"))]).systems[0].fallback, undefined);
    assert.equal(parseProposalIntake(raw, [user(input), user(content)]).systems[0].fallbackEvidence, undefined);
  }
  const proof = "Резерв проверили";
  const raw = { systems: [{ ...model, fallback: "tested", fallbackEvidence: proof }] };
  assert.equal(parseProposalIntake(raw, [user("Если резерв проверили, тогда обсудим условия.")]).systems[0].fallback, undefined);
  assert.equal(parseProposalIntake(raw, [user("Резерв проверили."), user("Уточню: переключение на второй массив не проверяли.")]).systems[0].fallback, undefined);
  assert.equal(parseProposalIntake(raw, [user("Резерв проверили."), user("Фактическое состояние резерва неизвестно.")]).systems[0].fallback, undefined);
  const none = { systems: [{ ...model, fallback: "none", fallbackEvidence: "Нет сведений о резерве." }] };
  assert.equal(parseProposalIntake(none, [user("Нет сведений о резерве.")]).systems[0].fallback, undefined);
});

test("keeps a warehouse in the location field and never treats it as an unnamed customer", () => {
  const withSite = parseProposalIntake({
    customer: "основной склад", systems: [{ ...model, location: "Основной склад" }],
  }, [user(input)]);
  assert.deepEqual(withSite.info, {});
  assert.equal(withSite.systems[0].location, "Основной склад");
  const missedSite = parseProposalIntake({
    customer: "основной склад", systems: [{ ...model }],
  }, [user(input)]);
  assert.deepEqual(missedSite.info, {});
  assert.equal(missedSite.systems[0].location, "На основном складе");
});

test("keeps names explicitly stated as customer or project and does not infer a site for multiple systems", () => {
  for (const [statement, name] of [
    ["Заказчик — ООО «Вектор».", "ООО Вектор"],
    ["Проект: «Склад 2027».", "Склад 2027"],
    ["Наша компания АО «Пульс».", "Пульс"],
  ]) {
    const result = parseProposalIntake({ customer: name, systems: [model] }, [user(statement), user(input)]);
    assert.equal(result.info.customer, name);
    assert.equal(result.systems[0].location, "На основном складе");
  }
  assert.equal(parseProposalIntake({
    customer: "Вектор", systems: [model],
  }, [assistant("Заказчик — ООО Вектор."), user(input)]).info.customer, undefined);
  const twoSites = parseProposalIntake({ systems: [model, { model: "DL380" }] },
    [user(input), user("В офисе один сервер DL380.")]);
  assert.ok(twoSites.systems.every((item) => item.location === undefined));
  const unrelated = parseProposalIntake({ systems: [model] },
    [user("В офисе прошла встреча. Нам нужна поддержка HPE 3PAR 8400.")]);
  assert.equal(unrelated.systems[0].location, undefined);
});

const billing = { family: "database", process: "биллинг", severity: "stop", impact: "Бизнес-критичная система" };
const inventory = [
  { family: "compute", quantity: 20 }, { family: "network", quantity: 10 }, { family: "storage", quantity: 2 },
];
const billingMessages = [
  user("Поддержка 24/7 для всей ИТ-функции. Критичная система — биллинг. Реакция 30 минут. Гарантированное восстановление за два часа."),
  user("Нужен мониторинг на 20 серверах, 10 сетевых устройствах и двух СХД."),
];

test("a named billing process links the three equipment groups and eliminates duplicate context rows", () => {
  const result = parseProposalIntake({
    systems: [billing, { ...billing, model: "Биллинг", impact: "Нужно восстановление за два часа" }, ...inventory],
    sla: { window: "24/7", reaction: 30, recovery: 2 },
  }, billingMessages);
  assert.deepEqual(result.systems, inventory.map((item) => ({ ...item, process: "биллинг" })));
  assert.deepEqual(result.processReferences, ["биллинг"]);
  assert.equal(result.commonProcess, "биллинг");
  assert.deepEqual(result.sla, { window: "24/7", reaction: 30, recovery: 2 });
});

test("supports a shared process in the corrected model response without reintroducing a logical row", () => {
  const result = parseProposalIntake({ businessProcess: "Биллинг", systems: inventory }, billingMessages);
  assert.deepEqual(result.systems, inventory.map((item) => ({ ...item, process: "Биллинг" })));
  assert.equal(result.commonProcess, "Биллинг");
});

test("keeps explicitly contracted application work and named database products as separate items", () => {
  const billingApp = { ...billing, model: "биллинг", work: "Прикладное сопровождение" };
  const postgres = { family: "database", model: "PostgreSQL", process: "биллинг" };
  const result = parseProposalIntake({ systems: [billingApp, postgres, ...inventory] },
    [...billingMessages, user("Нужно отдельное прикладное сопровождение биллинга.")]);
  assert.ok(result.systems.some(({ model }) => model === "биллинг"));
  assert.ok(result.systems.some(({ model }) => model === "PostgreSQL"));
  assert.equal(result.systems.length, 5);
});

test("does not assume common dependencies with several business processes or an explicit split", () => {
  const systems = [billing, { ...inventory[0], process: "биллинг" }, inventory[1], { ...inventory[2], process: "отгрузка" }];
  const result = parseProposalIntake({ systems }, [...billingMessages, user("Критичный процесс — отгрузка.")]);
  assert.equal(result.systems.length, 3);
  assert.deepEqual(result.systems.map(({ process }) => process), ["биллинг", undefined, "отгрузка"]);
  assert.equal(result.commonProcess, undefined);
  assert.match(result.questions.join(" "), /зависят от каждой группы/);
  const split = parseProposalIntake({ systems: [billing, ...inventory] },
    [...billingMessages, user("Два массива не связаны с биллингом.")]);
  assert.ok(split.systems.every(({ process }) => process === undefined));
});
