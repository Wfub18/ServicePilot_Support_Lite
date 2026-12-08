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
    ...model, quantity: 2, process: "отгрузка", impact: "Остановка отгрузки при отказе СХД",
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
