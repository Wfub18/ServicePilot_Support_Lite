const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { createServer, createChatHandler, sanitizeMessages, requestOpenAI } = require("../server");

// This test process never loads .env and cannot contact a provider via fetch.
const realFetch = global.fetch;
global.fetch = async () => { throw new Error("External network disabled in tests"); };
process.env.OPENAI_API_KEY = "test-only-placeholder-not-a-real-key";
delete process.env.VERCEL;
delete process.env.CHAT_ENABLED;
after(() => { global.fetch = realFetch; });
const messages = [{ role: "user", content: "Сколько стоит ESSENTIAL?" }];
const payload = JSON.stringify({ messages });
const answer = () => new Response(JSON.stringify({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: "45 000 ₽/мес. с НДС." }] }],
}), { headers: { "Content-Type": "application/json" } });

async function withServer(t, handler, run) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const port = server.address().port;
  function request({ path = "/api/chat", method = "POST", body = payload, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path, method,
        headers: { "Content-Type": "application/json", ...headers } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => { text += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on("error", reject);
      req.end(body);
    });
  }
  await run(request, port);
}

test("local assets and private paths", async (t) => {
  await withServer(t, createChatHandler(), async (request) => {
    for (const path of ["/", "/app.js", "/styles.css", "/favicon.svg", "/catalog.js", "/catalog-view.js", "/advisory.js", "/equipment-reference.js", "/proposal-intake.js"]) {
      assert.equal((await request({ path, method: "GET", body: "" })).status, 200);
    }
    for (const path of ["/.env", "/server.js", "/proposal-intake-prompt.js", "/ServicePilot_Support_Lite_SUBMIT.zip"]) {
      assert.equal((await request({ path, method: "GET", body: "" })).status, 404);
    }
  });
});

test("successful NDJSON and bounded provider request", async (t) => {
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async (url, options) => {
    calls++;
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(options.body);
    assert.equal(body.max_output_tokens, 1200);
    assert.equal(body.store, false);
    assert.deepEqual(body.input, messages);
    assert.ok(body.instructions.includes("ServicePilot"));
    return answer();
  } });
  await withServer(t, handler, async (request) => {
    const res = await request();
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /application\/x-ndjson/);
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(JSON.parse(res.text).type, "reply");
    assert.ok(res.text.endsWith("\n"));
    assert.equal(calls, 1);
  });
});

test("proposal intake uses a separate extraction instruction and returns validated fields", async (t) => {
  let calls = 0;
  const intakeMessages = [{ role: "user", content: "На складе две СХД HPE 3PAR 8400. При отказе останавливается отгрузка. Нужна реакция за 30 минут." }];
  const handler = createChatHandler({ fetchImplementation: async (_url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.deepEqual(body.input, intakeMessages);
    assert.match(body.instructions, /сообщил или подтвердил пользователь/);
    assert.equal(body.store, false);
    return new Response(JSON.stringify({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        customer: "склад",
        systems: [{ vendor: "HPE", model: "3PAR 8400", quantity: -4, family: "storage", coverage: "covered", impact: "Остановка отгрузки", fallback: "untested" }],
        sla: { reaction: 30, recovery: "2 часа" },
        variants: [{ type: "hybrid", costs: { operations: 50000, repairs: 0, contract: -1 } }],
        questions: ["Какой срок восстановления нужен?"],
        likeForLike: true,
      }) }] }],
    }));
  } });
  await withServer(t, handler, async (request) => {
    const res = await request({ body: JSON.stringify({ messages: intakeMessages, mode: "proposal-fields" }) });
    assert.equal(res.status, 200);
    const event = JSON.parse(res.text);
    assert.deepEqual(event, {
      type: "proposal-fields",
      data: {
        info: {}, systems: [{ family: "storage", vendor: "HPE", model: "3PAR 8400", impact: "Остановка отгрузки", process: "отгрузка", location: "На складе" }],
        sla: { reaction: 30 }, economy: {},
        variants: [{ type: "hybrid", costs: { operations: 50000, repairs: 0 } }],
        questions: ["Какой срок восстановления нужен?"],
      },
    });
    const invalid = await request({ body: JSON.stringify({ messages, mode: "custom" }) });
    assert.equal(invalid.status, 400);
    assert.equal(calls, 1);
  });
});

test("proposal intake keeps a malformed model reply out of the frontend", async (t) => {
  const handler = createChatHandler({ fetchImplementation: async () => answer() });
  await withServer(t, handler, async (request) => {
    const result = await request({ body: JSON.stringify({ messages, mode: "proposal-fields" }) });
    assert.equal(JSON.parse(result.text).type, "error");
  });
});

test("invalid input never calls provider", async (t) => {
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async () => { calls++; return answer(); } });
  await withServer(t, handler, async (request) => {
    for (const body of ["{", "null", "{}", JSON.stringify({ messages: [{ role: "system", content: "bad" }] })]) {
      assert.equal((await request({ body })).status, 400);
    }
    assert.equal((await request({ body: "x".repeat(100001) })).status, 413);
    assert.equal(calls, 0);
  });
});

test("method, media type and origin rejected", async (t) => {
  await withServer(t, createChatHandler(), async (request) => {
    assert.equal((await request({ method: "GET", body: "" })).status, 405);
    assert.equal((await request({ headers: { "Content-Type": "text/plain" } })).status, 415);
    assert.equal((await request({ headers: { Origin: "https://elsewhere.example" } })).status, 403);
  });
});

test("history has bounded count and aggregate size", () => {
  assert.equal(sanitizeMessages(Array(30).fill(messages[0])).length, 24);
  assert.equal(sanitizeMessages([{ role: "user", content: "a".repeat(4001) }]), null);
  assert.equal(sanitizeMessages(Array(5).fill({ role: "user", content: "a".repeat(4000) })), null);
});

test("per-client rate limit and recovery", async (t) => {
  let time = 100000;
  let calls = 0;
  const handler = createChatHandler({ now: () => time, fetchImplementation: async () => { calls++; return answer(); } });
  await withServer(t, handler, async (request) => {
    for (let i = 0; i < 6; i++) assert.equal((await request()).status, 200);
    const limited = await request();
    assert.equal(limited.status, 429);
    assert.equal(limited.headers["retry-after"], "60");
    assert.equal(calls, 6);
    time += 60000;
    assert.equal((await request()).status, 200);
  });
});

test("per-process total rate limit across Vercel IPs", async (t) => {
  process.env.VERCEL = "1";
  t.after(() => { delete process.env.VERCEL; });
  await withServer(t, createChatHandler({ fetchImplementation: async () => answer() }), async (request) => {
    for (let i = 0; i < 30; i++) {
      assert.equal((await request({ headers: { "x-vercel-forwarded-for": `192.0.2.${i}` } })).status, 200);
    }
    assert.equal((await request({ headers: { "x-vercel-forwarded-for": "192.0.2.99" } })).status, 429);
  });
});

test("concurrency limit releases its slot", async (t) => {
  const pending = [];
  const handler = createChatHandler({ fetchImplementation: () => new Promise((resolve) => pending.push(resolve)) });
  await withServer(t, handler, async (request) => {
    const first = request();
    const second = request();
    while (pending.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal((await request()).status, 429);
    pending.splice(0).forEach((resolve) => resolve(answer()));
    assert.equal((await first).status, 200);
    assert.equal((await second).status, 200);
    const next = request();
    while (!pending.length) await new Promise((resolve) => setTimeout(resolve, 5));
    pending.shift()(answer());
    assert.equal((await next).status, 200);
  });
});

test("provider failure: generic NDJSON, safe logs, no retries", async (t) => {
  const logs = [];
  const original = console.error;
  console.error = (...args) => logs.push(args.join(" "));
  t.after(() => { console.error = original; });
  let calls = 0;
  await withServer(t, createChatHandler({ fetchImplementation: async () => {
    calls++;
    throw new Error("sensitive-provider-text " + process.env.OPENAI_API_KEY, { cause: "sensitive-cause" });
  } }), async (request) => {
    const res = await request();
    assert.equal(JSON.parse(res.text).type, "error");
    assert.equal(calls, 1);
    assert.equal(logs.join("\n"), "[chat] request_failed");
    assert.doesNotMatch(res.text, /sensitive|test-only/);
  });
});

test("provider HTTP errors, empty and truncated answers rejected", async () => {
  for (const response of [new Response('{"error":{"message":"sensitive"}}', { status: 401 }),
    new Response('{}'), new Response('{"status":"incomplete","output":[]}')]) {
    await assert.rejects(requestOpenAI(messages, async () => response));
  }
});

test("timeout aborts the mock provider", async (t) => {
  process.env.OPENAI_TIMEOUT_MS = "20";
  t.after(() => { delete process.env.OPENAI_TIMEOUT_MS; });
  // Keeps the process alive while AbortSignal.timeout's unref'ed timer runs.
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(requestOpenAI(messages, async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })), { name: "TimeoutError" });
  } finally { clearTimeout(keepAlive); }
});

test("kill switch and missing configuration never call provider", async (t) => {
  let calls = 0;
  const stub = async () => { calls++; return answer(); };
  process.env.CHAT_ENABLED = "false";
  try {
    await withServer(t, createChatHandler({ fetchImplementation: stub }), async (request) => {
      assert.equal((await request()).status, 503);
    });
  } finally { delete process.env.CHAT_ENABLED; }
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try { await assert.rejects(requestOpenAI(messages, stub)); }
  finally { process.env.OPENAI_API_KEY = key; }
  assert.equal(calls, 0);
});

test("Vercel export accepts pre-parsed JSON body", async (t) => {
  global.fetch = async () => answer();
  t.after(() => { global.fetch = async () => { throw new Error("External network disabled in tests"); }; });
  const handler = require("../api/chat");
  await withServer(t, (req, res) => { req.body = { messages }; return handler(req, res); }, async (request) => {
    assert.equal(JSON.parse((await request()).text).type, "reply");
  });
});

test("client disconnect cancels the mock provider", async (t) => {
  let started;
  let cancelled;
  const ready = new Promise((resolve) => { started = resolve; });
  const aborted = new Promise((resolve) => { cancelled = resolve; });
  const handler = createChatHandler({ fetchImplementation: async (_url, { signal }) => {
    started();
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => { cancelled(); reject(signal.reason); }, { once: true });
    });
  } });
  await withServer(t, handler, async (_request, port) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/api/chat", method: "POST",
      headers: { "Content-Type": "application/json" } });
    req.on("error", () => {});
    req.end(payload);
    await ready;
    req.destroy();
    await aborted;
  });
});

test("unchanged npm start entrypoint starts locally", async (t) => {
  const script = JSON.parse(fs.readFileSync("package.json")).scripts.start;
  assert.equal(script, "node --env-file-if-exists=.env server.js");
  // Execute the exact Node command used by npm start; no npm installation needed.
  const child = spawn(process.execPath, script.split(" ").slice(1), {
    env: { ...process.env, PORT: "31987", CHAT_ENABLED: "false" },
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => { child.kill(); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Local start timeout")), 5000);
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited: ${code}`)); });
    child.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("http://127.0.0.1:31987")) { clearTimeout(timer); resolve(); }
    });
  });
  await new Promise((resolve, reject) => {
    http.get("http://127.0.0.1:31987/", (res) => {
      assert.equal(res.statusCode, 200);
      res.resume();
      res.on("end", resolve);
    }).on("error", reject);
  });
});

test("Vercel cancellation reaches provider and releases handlers", async (t) => {
  for (const mode of ["error", "signal", "already-aborted"]) {
    await t.test(mode, { timeout: 3000 }, async (t) => {
      const cancellation = new AbortController();
      if (mode === "already-aborted") cancellation.abort();
      let incoming;
      let calls = 0;
      let providerSignal;
      let started;
      const ready = new Promise((resolve) => { started = resolve; });
      const handler = createChatHandler({ fetchImplementation: async (_url, { signal }) => {
        calls++;
        if (calls > 1) return answer();
        providerSignal = signal;
        started();
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      } });
      await withServer(t, (req, res) => {
        incoming = req;
        req.body = { messages };
        // Node 24 exposes a getter-only signal; explicitly override it in this mock.
        Object.defineProperty(req, "signal", { value: cancellation.signal });
        return handler(req, res);
      }, async (request) => {
        const pending = request();
        if (mode !== "already-aborted") {
          await ready;
          if (mode === "error") incoming.emit("error", new Error("aborted"));
          else cancellation.abort();
        }
        assert.equal((await pending).text, "");
        assert.equal(incoming.listenerCount("error"), 0);
        if (mode === "already-aborted") assert.equal(calls, 0);
        else assert.equal(providerSignal.aborted, true);
      });
    });
  }
});

test("interrupted upload is handled without a provider call", async (t) => {
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async () => { calls++; return answer(); } });
  await withServer(t, handler, async (request, port) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/api/chat", method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": "100" } });
    req.on("error", () => {});
    req.write('{"messages":');
    await new Promise((resolve) => setTimeout(resolve, 20));
    req.destroy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(calls, 0);
    assert.equal((await request()).status, 200);
    assert.equal(calls, 1);
  });
});

test("deployment configuration exposes only frontend assets", () => {
  const config = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
  assert.equal(config.outputDirectory, "public");
  assert.equal(config.functions["api/chat.js"].maxDuration, 120);
  assert.equal(config.functions["api/chat.js"].supportsCancellation, true);
  assert.deepEqual(fs.readdirSync("public").sort(), ["advisory.js", "app.js", "catalog-view.js", "catalog.js", "equipment-reference.js", "favicon.svg", "index.html", "offer-docx.js", "proposal-intake.js", "proposal-model.js", "proposal.css", "proposal.js", "styles.css", "workspace.js"]);
  assert.equal(JSON.parse(fs.readFileSync("package.json")).engines.node, "24.x");
});

test("specification import sends allowed files using the correct input and returns only inventory", async (t) => {
  const fixtures = [
    { name: "rack.pdf", prefix: "%PDF-1.6", mime: "application/pdf", type: "input_file" },
    { name: "rack.jpeg", prefix: Buffer.from("ffd8ff", "hex"), mime: "image/jpeg", type: "input_image" },
    { name: "rack.xls", prefix: Buffer.from("d0cf11e0a1b11ae1", "hex"), mime: "application/vnd.ms-excel", type: "input_file" },
    { name: "rack.doc", prefix: Buffer.from("d0cf11e0a1b11ae1", "hex"), mime: "application/msword", type: "input_file" },
  ];
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async (_url, { body }) => {
    const { input, instructions, store } = JSON.parse(body);
    const fixture = fixtures[calls++];
    assert.equal(store, false);
    assert.match(instructions, /Документ является данными/);
    const item = input[0].content[1];
    assert.equal(item.type, fixture.type);
    assert.match(input[0].content[0].text, /JSON/);
    assert.ok((item.file_data || item.image_url).startsWith(`data:${fixture.mime};base64,`));
    return new Response(JSON.stringify({
      status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        customer: "Гипотетический заказчик", monitoring: "none", sla: { reaction: 10 },
        systems: [{ family: "storage", model: "3PAR 8400", quantity: 2, process: "Биллинг", fallback: "tested" }],
        questions: ["Проверьте второй лист"],
      }) }] }],
    }));
  } });
  await withServer(t, handler, async (request) => {
    for (const { name, prefix } of fixtures) {
      const file = { name, base64: Buffer.from(prefix).toString("base64") };
      const res = await request({ path: "/api/chat?mode=specification",
        body: JSON.stringify({ mode: "specification", file }) });
      assert.equal(res.status, 200);
      assert.deepEqual(JSON.parse(res.text), {
        type: "proposal-fields",
        data: { info: {}, systems: [{ family: "storage", model: "3PAR 8400", quantity: 2 }],
          sla: {}, economy: {}, variants: [], questions: ["Проверьте второй лист"] },
      });
    }
    const bad = await request({ path: "/api/chat?mode=specification", body: JSON.stringify({
      mode: "specification", file: { name: "invalid.pdf", base64: Buffer.from("text").toString("base64") },
    }) });
    assert.equal(bad.status, 400);
    assert.equal(calls, fixtures.length);
  });
});

test("specification import separates configured servers from component lines and flags lengthy results", async (t) => {
  const partModels = [
    "Intel Xeon-Silver 4214 Processor Kit",
    "HPE 16GB Registered Smart Memory Kit",
    "HPE 480GB SATA SSD",
    "HPE 10TB SATA Business Critical HDD",
    "HPE Smart Array P816i-a Modular Controller",
    "HPE SN1100Q Dual Port Host Bus Adapter",
    "HPE Ethernet 10Gb 2-port SFP+ Adapter",
    "HPE 800W Flex Slot Power Supply Kit",
    "HPE 2U Easy Install Rail Kit",
  ];
  const baseModels = [
    "HPE ProLiant DL380 Gen10 12LFF CTO Server",
    "HPE MSA 2060 SAS 2U SSD Storage Array",
    "APC Smart-UPS Uninterruptible Power Supply",
  ];
  const output = {
    systems: [
      ...baseModels.map((model, index) => ({ model, family: "compute", quantity: index === 0 ? 4 : 1 })),
      ...partModels.map((model) => ({ model, family: "compute", quantity: 24 })),
    ],
    components: [{ model: "Комплект крепежа", quantity: 1 }],
    truncated: true,
  };
  const handler = createChatHandler({ fetchImplementation: async () => new Response(JSON.stringify({
    status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
  })) });
  await withServer(t, handler, async (request) => {
    const file = { name: "rack.xlsx", base64: Buffer.from("504b0304", "hex").toString("base64") };
    const res = await request({ path: "/api/chat?mode=specification",
      body: JSON.stringify({ mode: "specification", file }) });
    const { data } = JSON.parse(res.text);
    assert.deepEqual(data.systems.map(({ model }) => model), baseModels);
    assert.equal(data.systems[0].quantity, 4);
    assert.deepEqual(data.components.map(({ model }) => model), ["Комплект крепежа", ...partModels]);
    assert.match(data.questions.join(" "), /Список может быть неполным/);
  });
});

test("proposal drafting keeps the selected model and discards generated economic conclusions", async (t) => {
  const handler = createChatHandler({ fetchImplementation: async (_url, { body }) => {
    const { instructions, input, store } = JSON.parse(body);
    assert.match(instructions, /по подтверждённым пользователем сведениям/);
    assert.match(instructions, /Экономическое обоснование строит приложение/);
    assert.equal(input[0].role, "developer");
    assert.match(input[0].content, /JSON/);
    assert.deepEqual(input.slice(1), messages);
    assert.equal(store, false);
    return new Response(JSON.stringify({
      status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        supportModel: "outsourcing", included: ["Мониторинг СХД", "Цена 1000 рублей"],
        slaReason: "Отказ хранилища останавливает отгрузку.",
        economics: "У текущей схемы более высокие прямые и аварийные затраты.", questions: ["Проверить срок доставки запчастей"],
      }) }] }],
    }));
  } });
  await withServer(t, handler, async (request) => {
    const res = await request({ body: JSON.stringify({ mode: "service-proposal", messages, preferred: "hybrid" }) });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.text), { type: "service-proposal", data: {
      supportModel: "hybrid", included: ["Мониторинг СХД"], slaReason: "Отказ хранилища останавливает отгрузку.",
      questions: ["Проверить срок доставки запчастей"],
    } });
  });
});

test("document workflow reports safe failure stages without logging the document or upstream messages", async (t) => {
  const logs = [];
  const original = console.error;
  console.error = (...args) => logs.push(args.join(" "));
  t.after(() => { console.error = original; });
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
  const cases = [
    [reply({ error: { code: "invalid_value", message: "private provider message" } }, 400),
      { stage: "provider_http", attempt: 1, status: 400, code: "invalid_value" }],
    [reply({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }),
      { stage: "provider_output_incomplete", attempt: 1, code: "max_output_tokens" }],
    [reply({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "private non-JSON answer" }] }] }),
      { stage: "result_validation" }],
  ];
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async () => cases[calls++][0] });
  const file = { name: "private customer filename.pdf", base64: Buffer.from("%PDF-private-content").toString("base64") };
  await withServer(t, handler, async (request) => {
    const body = JSON.stringify({ mode: "specification", file });
    for (const [, expected] of cases) {
      const result = await request({ path: "/api/chat?mode=specification", body });
      assert.equal(result.status, 200);
      assert.equal(JSON.parse(result.text).type, "error");
      const log = logs.shift();
      assert.equal(log, "[chat] request_failed " + JSON.stringify({ operation: "specification", ...expected }));
    }
    const key = process.env.OPENAI_API_KEY;
    try {
      delete process.env.OPENAI_API_KEY;
      const result = await request({ path: "/api/chat?mode=specification", body });
      assert.equal(JSON.parse(result.text).type, "error");
      assert.equal(logs.shift(), '[chat] request_failed {"operation":"specification","stage":"provider_not_configured"}');
    } finally {
      process.env.OPENAI_API_KEY = key;
    }
    assert.equal(calls, cases.length);
    assert.deepEqual(logs, []);
  });
});

test("general consultation receives the current calculation alongside the chat history", async (t) => {
  const context = JSON.stringify({
    items: [{ model: "ProLiant DL380", quantity: 5, process: "Биллинг" }],
    targets: { window: { value: "24/7" }, reaction: { value: 30 }, recovery: { value: 8 } },
    monitoring: "required",
  });
  const messages = [
    { role: "user", content: "Как удешевить поддержку без ухудшения качества? Пока оцениваем четыре сервера." },
    { role: "assistant", content: "Хорошо." },
    { role: "user", content: "Помоги" },
  ];
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async (_url, { body }) => {
    const data = JSON.parse(body);
    calls++;
    assert.match(data.instructions, /актуальные поля при расхождении со старой перепиской/);
    assert.match(data.instructions, /Не переспрашивай указанные значения/);
    assert.match(data.instructions, /варианты оптимизации с сохранением обязательных условий поддержки/);
    assert.match(data.instructions, /назови шаг и видимую подпись поля/);
    assert.match(data.instructions, /уровни SLA могут различаться/);
    assert.deepEqual(data.input, [
      ...messages.slice(0, -1),
      { role: "user", content: `Справочные данные текущего расчёта:\n${context}` },
      messages.at(-1),
    ]);
    return answer();
  } });
  await withServer(t, handler, async (request) => {
    const result = await request({ body: JSON.stringify({ messages, context }) });
    assert.equal(result.status, 200);
    assert.equal(JSON.parse(result.text).type, "reply");
    assert.equal((await request({ body: JSON.stringify({ messages, context: {} }) })).status, 400);
    assert.equal(calls, 1);
  });
});

test("offer discussion receives a separate snapshot and returns text without extraction", async (t) => {
  const snapshot = JSON.stringify({ items: [{ model: "3PAR 8400", quantity: 2 }],
    targets: { reaction: { value: 30 }, recovery: { value: 2 } } });
  const conversation = [
    { role: "user", content: "Что уточнить по P1?" },
    { role: "assistant", content: "Уточнить начало отсчёта." },
    { role: "user", content: "Что ещё спросить?" },
  ];
  const reply = "Уточните процедуру эскалации. Реакция P1 — 30 минут. Условия восстановления — отдельный пункт.";
  let calls = 0;
  const handler = createChatHandler({ fetchImplementation: async (_url, { body }) => {
    const data = JSON.parse(body);
    calls++;
    assert.match(data.instructions, /Не спрашивай повторно/);
    assert.match(data.instructions, /Длительность действия обхода не определяет допустимый простой/);
    assert.deepEqual(data.input, [
      { role: "user", content: `Справочные данные текущего предложения:\n${snapshot}` },
      ...conversation,
    ]);
    assert.equal(data.text, undefined);
    assert.equal(data.store, false);
    return new Response(JSON.stringify({
      status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: reply }] }],
    }));
  } });
  await withServer(t, handler, async (request) => {
    const data = { mode: "offer-review", messages: conversation };
    const result = await request({ body: JSON.stringify({ ...data, context: snapshot }) });
    assert.deepEqual(JSON.parse(result.text), { type: "offer-review", data: { reply } });
    assert.equal((await request({ body: JSON.stringify(data) })).status, 400);
    assert.equal((await request({ body: JSON.stringify({ ...data, context: snapshot, messages: conversation.slice(0, 2) }) })).status, 400);
    assert.equal(calls, 1);
  });
});
