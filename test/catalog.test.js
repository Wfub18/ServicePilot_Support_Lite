const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const vm = require("node:vm");
const { catalog, buildSystemPrompt, getConsultationSummary } = require("../consultation");
const { knowledge, calculateTco, compareTco } = require("../public/advisory");
const { SYSTEM_PROMPT, requestOpenAI, createChatHandler, createServer } = require("../server");
const scenarios = require("./fixtures/consultation-scenarios.json");

test("catalog v1.0 preserves the supplied package prices, scope and SLA", () => {
  assert.equal(catalog.version, "1.0");
  assert.equal(catalog.date, "2026-08-16");
  assert.deepEqual(catalog.packages.map((p) => [p.name, p.priceRub, p.minimumMonths, p.extraUserRub]), [
    ["ESSENTIAL", 45000, 3, 900], ["BUSINESS", 120000, 6, 800], ["CRITICAL", 260000, 12, 700],
  ]);
  assert.deepEqual(catalog.packages.map((p) => p.users), [
    { min: 20, max: 50 }, { min: 51, max: 150 }, { min: 100, max: 300 },
  ]);
  assert.deepEqual(catalog.packages.map((p) => p.monitoringDevices), [0, 20, 50]);
  for (const p of catalog.packages) assert.equal(Number(p.price.split(" ₽")[0].replaceAll(" ", "")), p.priceRub);
  const business = catalog.packages.find(({ id }) => id === "business");
  assert.equal(business.price, "120 000 ₽/мес. с НДС");
  assert.equal(business.visits, "4 плановых выезда в месяц в пределах Москвы, каждый до 4 часов.");
  assert.equal(business.monitoring, "Мониторинг до 20 согласованных серверов или сетевых устройств.");
  assert.deepEqual(catalog.packages.map((p) => p.reaction.P1), [
    "до 60 минут в часы поддержки", "до 30 минут в часы поддержки", "до 15 минут",
  ]);
  assert.match(catalog.common.sla, /Гарантированный срок восстановления.*не предусматривают/);
});

function renderCatalog(source) {
  class Element {
    constructor() { this.children = []; this.text = ""; }
    set textContent(value) { this.text = value; }
    get textContent() { return this.text + this.children.map((c) => c.textContent).join("\n"); }
    append(...children) { this.children.push(...children); }
  }
  const nodes = Object.fromEntries(["#catalog-notice", "#catalog-packages", "#catalog-common"].map((id) => [id, new Element()]));
  const context = vm.createContext({ ServicePilotCatalog: source,
    document: { querySelector: (id) => nodes[id], createElement: () => new Element() } });
  vm.runInContext(fs.readFileSync("public/catalog-view.js", "utf8"), context);
  return Object.values(nodes).map((node) => node.textContent).join("\n");
}

test("browser and Node load the same catalog; every displayed condition comes from it", () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync("public/catalog.js", "utf8"), context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.ServicePilotCatalog)), catalog);
  const displayed = renderCatalog(catalog);
  assert.ok(displayed.includes(catalog.notice));
  for (const p of catalog.packages) {
    for (const field of ["name", "price", "eligibility", "support", "visits", "emergency", "monitoring", "reporting", "launch"]) {
      if (p[field]) assert.ok(displayed.includes(p[field]), `${p.name}: ${field}`);
    }
    for (const value of Object.values(p.reaction)) assert.ok(displayed.includes(value));
    assert.ok(displayed.includes(`${p.extraUserRub} ₽/мес.`));
  }
  for (const value of Object.values(catalog.common)) assert.ok(displayed.includes(value));
  assert.ok(SYSTEM_PROMPT.includes(JSON.stringify(catalog, null, 2)));
});

test("changing catalog data updates both UI and prompt without a second price list", () => {
  const changed = structuredClone(catalog);
  changed.packages[0].price = "Учебная контрольная цена";
  changed.packages[0].reaction.P1 = "Контрольная реакция";
  assert.match(renderCatalog(changed), /Учебная контрольная цена/);
  assert.match(renderCatalog(changed), /Контрольная реакция/);
  assert.match(buildSystemPrompt(changed), /Учебная контрольная цена/);
  assert.match(buildSystemPrompt(changed), /Контрольная реакция/);
  const html = fs.readFileSync("public/index.html", "utf8");
  assert.ok(html.indexOf('/catalog.js') < html.indexOf('/catalog-view.js'));
  assert.doesNotMatch(html, /Basic Support|Business Support|3 000 ₽|5 000 ₽|90 000 ₽/);
  assert.doesNotMatch(SYSTEM_PROMPT, /Basic Support|Business Support|Remote Support|On-site Engineer|90 000 ₽/);
});

function configureMockProviderKey(t) {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only-placeholder-not-a-real-key";
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  });
}

test("incomplete scenario reaches the provider with separate-user clarification instructions", async (t) => {
  configureMockProviderKey(t);
  const history = [{ role: "user", content: scenarios.T01[0] }];
  let calls = 0;
  const result = await requestOpenAI(history, async (_url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.deepEqual(body.input, history);
    assert.ok(body.instructions.includes(JSON.stringify(catalog, null, 2)));
    assert.match(body.instructions, /не сообщает число пользователей/);
    assert.match(body.instructions, /Пока не получены ответы на важные для выбора вопросы, не выбирай пакет/);
    assert.match(body.instructions, /ТОЛЬКО к мониторингу/);
    return new Response(JSON.stringify({ status: "completed", output: [
      { type: "message", content: [{ type: "output_text", text: "Сколько пользователей?" }] },
    ] }));
  });
  assert.equal(calls, 1);
  assert.equal(result, "Сколько пользователей?");
});

test("nonstandard SLA and mixed schedule require individual assessment and an honest chat summary", () => {
  assert.match(SYSTEM_PROMPT, /гарантированное восстановление \(например за два часа\)/);
  assert.match(SYSTEM_PROMPT, /смешанный график для части систем/);
  assert.match(SYSTEM_PROMPT, /Не обещай решить это переходом на CRITICAL/);
  assert.match(SYSTEM_PROMPT, /Резюме для менеджера/);
  assert.match(SYSTEM_PROMPT, /Никогда не говори, что отправил данные/);
  assert.match(catalog.common.individual, /Точный отсчёт реакции вне часов поддержки/);
  assert.match(SYSTEM_PROMPT, /Проверяй часы и дни поддержки отдельно/);
  assert.match(SYSTEM_PROMPT, /Учитывай только явно указанный предел бюджета/);
  assert.match(SYSTEM_PROMPT, /сравни подходящий пакет/);
});

test("the consultation distinguishes ambiguous client wording from confirmed requirements and does not repeat summaries", () => {
  assert.match(SYSTEM_PROMPT, /Начни с ответа на последний вопрос клиента/);
  assert.match(SYSTEM_PROMPT, /главное, чтобы восстановили» описывает желаемый результат/);
  assert.match(SYSTEM_PROMPT, /не записывай предполагаемые модели и количество как факт/);
  assert.match(SYSTEM_PROMPT, /не повод требовать месячный лимит/);
  assert.match(SYSTEM_PROMPT, /Если клиент спрашивает цену такого набора, скажи прямо, что она рассчитывается индивидуально/);
  assert.match(SYSTEM_PROMPT, /Если такой блок уже есть в истории, повтори его только по явной просьбе/);
  assert.match(SYSTEM_PROMPT, /Сам вопрос о цене или назначении резюме такой просьбой не является/);
});

test("the advisory guide reaches the model and keeps recommendations grounded in business impact", () => {
  assert.ok(SYSTEM_PROMPT.includes(JSON.stringify(knowledge)));
  assert.match(SYSTEM_PROMPT, /начни с бизнес-процесса и последствий сбоя/);
  assert.match(SYSTEM_PROMPT, /потерю данных по времени; RTO — целевое время восстановления сервиса/);
  assert.match(SYSTEM_PROMPT, /не подтверждает покрытие конкретной модели, OEM-статус/);
  assert.match(SYSTEM_PROMPT, /один период, одинаковый состав систем и одинаковый учёт НДС/);
  assert.match(SYSTEM_PROMPT, /Не придумывай стоимость часа простоя/);
});

test("TCO counts recurring and one-time outlays, distinguishing an unknown estimate from zero", () => {
  const option = { contract: 60000, operations: 20000, oneTime: 0, repairs: 150000, downtimeHours: 8 };
  assert.deepEqual(calculateTco(12, option, 40000), { direct: 1110000, downtime: 320000, total: 1430000 });
  assert.deepEqual(calculateTco(12, option), { direct: 1110000, downtime: null, total: null });
  assert.deepEqual(calculateTco(12, { ...option, downtimeHours: null }, 40000),
    { direct: 1110000, downtime: null, total: null });
  assert.deepEqual(calculateTco(12, { ...option, downtimeHours: 0 }, 40000),
    { direct: 1110000, downtime: 0, total: 1110000 });
  assert.throws(() => calculateTco(12, { ...option, contract: Number.MAX_SAFE_INTEGER }, 40000), RangeError);
});

test("the TCO threshold compares direct costs even when downtime duration is unknown", () => {
  const current = { contract: 45000, operations: 50000, oneTime: 25000, repairs: 35000, downtimeHours: 40 };
  const alternative = { contract: 75000, operations: 45000, oneTime: 35000, repairs: 15000, downtimeHours: null };
  assert.deepEqual(compareTco(12, [current, alternative], 15000), {
    estimates: [
      { direct: 1200000, downtime: 600000, total: 1800000 },
      { direct: 1490000, downtime: null, total: null },
    ],
    higherCost: 1,
    breakEvenHours: 290000 / 15000,
  });
  assert.equal(compareTco(12, [alternative, current], 15000).higherCost, 0);
  assert.equal(compareTco(12, [current, alternative]).breakEvenHours, null);
  assert.equal(compareTco(12, [current, alternative], 0).breakEvenHours, null);
  assert.equal(compareTco(12, [current, current], 15000).higherCost, null);
});

test("only complete consultation summaries are eligible for copying", () => {
  const summary = [
    "Резюме для менеджера",
    "Требования клиента: 80 пользователей, рабочие дни 08:00–20:00, P1 до 30 минут.",
    "Решение: BUSINESS, 120 000 ₽/мес. с НДС.",
    "Открытые вопросы: перечень систем.",
  ].join("\n");
  assert.equal(getConsultationSummary(`Подходит BUSINESS.\r\n\r\n**${summary.replaceAll("\n", "\r\n")}**`), summary);
  assert.equal(getConsultationSummary("Сколько пользователей?"), null);
  assert.equal(getConsultationSummary(summary.replace("перечень систем.", "")), null);
  assert.equal(getConsultationSummary(`${summary}\nДополнительный текст после резюме`), null);
});

async function postChat(server, messages) {
  const request = http.request(`http://127.0.0.1:${server.address().port}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const ready = once(request, "response");
  request.end(JSON.stringify({ messages }));
  const [response] = await ready;
  assert.match(response.headers["content-type"], /application\/x-ndjson/);
  let body = "";
  response.setEncoding("utf8");
  for await (const chunk of response) body += chunk;
  return JSON.parse(body);
}

test("T01 sends Business inclusions and VAT wording and carries them into the copyable summary", async (t) => {
  configureMockProviderKey(t);
  const business = catalog.packages.find(({ id }) => id === "business");
  const clarification = "Сколько пользователей и офисов? Какой график, реакция P1 и бюджет нужны?";
  const inclusions = `${business.visits} ${business.monitoring}`;
  const recommendation = `Рекомендую BUSINESS за ${business.price}, минимум 6 месяцев. Поддержка в рабочие дни 08:00–20:00, P1 до 30 минут. ${inclusions} Пользоваться этими услугами необязательно.`;
  const summary = [
    "Резюме для менеджера",
    "Требования клиента: 80 пользователей, один офис, рабочие дни 08:00–20:00, P1 до 30 минут. Выезды и мониторинг не нужны.",
    `Решение: BUSINESS — ${business.price}. ${inclusions}`,
    "Открытые вопросы: Нет.",
  ].join("\n");
  const firstTurn = [{ role: "user", content: scenarios.T01[0] }];
  const secondTurn = [...firstTurn, { role: "assistant", content: clarification }, { role: "user", content: scenarios.T01[1] }];
  const fullReply = `${recommendation}\n\n${summary}`;
  let calls = 0;
  const chat = createChatHandler({ fetchImplementation: async (_url, options) => {
    const { input, instructions } = JSON.parse(options.body);
    assert.deepEqual(input, [firstTurn, secondTurn][calls]);
    for (const fact of [business.price, business.visits, business.monitoring]) assert.ok(instructions.includes(fact));
    assert.match(instructions, /цену из поля price дословно, включая «с НДС»/);
    assert.match(instructions, /в рекомендации и резюме отдельно укажи его потребность и фактические условия/);
    assert.match(instructions, /Если услуги входят в пакет, скажи, что клиенту не обязательно ими пользоваться/);
    assert.match(instructions, /Решение: рекомендованный пакет с точной учебной ценой из поля price/);
    const text = calls++ === 0 ? clarification : fullReply;
    return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }] });
  } });
  const server = createServer(chat);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  assert.deepEqual(await postChat(server, firstTurn), { type: "reply", reply: clarification });
  assert.deepEqual(await postChat(server, secondTurn), { type: "reply", reply: fullReply, summary });
  assert.equal(calls, 2);
});

test("NDJSON keeps the reply and adds the copyable summary for an individual assessment", async (t) => {
  configureMockProviderKey(t);
  const summary = [
    "Резюме для менеджера",
    "Требования клиента: 420 пользователей, 24/7, P1 до 10 минут, восстановление до 30 минут.",
    "Решение: индивидуальная оценка, стандартный SLA не покрывает требования.",
    "Открытые вопросы: объём мониторинга и количество выездов.",
  ].join("\n");
  const text = `Стандартный CRITICAL предусматривает реакцию P1 до 15 минут.\n\n${summary}`;
  const chat = createChatHandler({ fetchImplementation: async (_url, options) => {
    assert.equal(JSON.parse(options.body).input[0].content, scenarios.T02[0]);
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    });
  } });
  const server = createServer(chat);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const result = await postChat(server, [{ role: "user", content: scenarios.T02[0] }]);
  assert.deepEqual(result, { type: "reply", reply: text, summary });
});
