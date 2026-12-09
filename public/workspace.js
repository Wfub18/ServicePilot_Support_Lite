(function () {
  const views = new Map(Array.from(document.querySelectorAll("[data-workspace-view]"), (view) => [view.id, view]));
  const shell = document.querySelector(".app-shell");
  const aliases = { "chat-heading": "consultation", "message-input": "consultation", "catalog-heading": "catalog" };
  let active;
  function show(id, { focus = false, updateUrl = true } = {}) {
    const next = views.has(id) ? id : aliases[id] || "home";
    if (updateUrl && location.hash !== `#${next}`) history.pushState(null, "", `#${next}`);
    if (next === active) return;
    active = next;
    shell.hidden = next === "finished";
    for (const [viewId, view] of views) view.hidden = viewId !== active;
    for (const link of document.querySelectorAll("[data-workspace-link]")) {
      if (link.dataset.workspaceLink === active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    window.scrollTo(0, 0);
    document.dispatchEvent(new CustomEvent("servicepilot:view", { detail: active }));
    if (focus) {
      const heading = views.get(active).querySelector("h1, h2");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
    }
  }

  function showLocation() {
    show(location.hash.slice(1), { updateUrl: false });
  }
  window.addEventListener("hashchange", showLocation);
  window.addEventListener("popstate", showLocation);
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href^='#']");
    if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const id = link.hash.slice(1);
    if (!views.has(id) && !Object.hasOwn(aliases, id)) return;
    event.preventDefault();
    show(id, { focus: true });
    if (id === "message-input") document.querySelector("#message-input").focus();
  });
  showLocation();

  async function request(mode, payload, { signal, onRetry }) {
    const endpoint = mode === "specification" ? "/api/chat?mode=specification" : "/api/chat";
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, mode }), signal,
    });
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      throw new Error(error || "Не удалось связаться с AI. Повторите попытку.");
    }
    let outcome;
    await readChatEvents(response, (event) => {
      if (event.type === "status") onRetry();
      else outcome = event;
    }, signal);
    const expected = mode === "specification" ? "proposal-fields" : mode;
    if (outcome?.type !== expected || !outcome.data) {
      throw new Error(outcome?.error || "AI не вернул данные для этого действия.");
    }
    return outcome.data;
  }

  globalThis.ServicePilotWorkspace = { show, request, openSpecification };
  for (const button of document.querySelectorAll("[data-workspace-close]")) {
    button.addEventListener("click", () => button.closest("dialog").close());
  }

  const dialog = document.querySelector("#specification-dialog");
  const form = document.querySelector("#specification-form");
  const input = document.querySelector("#specification-file");
  const status = document.querySelector("#specification-status");
  const destination = document.querySelector("#specification-destination");
  const startNew = document.querySelector("#specification-start-new");
  const submit = form.querySelector("button[type=submit]");
  const extensions = input.accept.split(",");
  let run;
  let newCalculation = false;

  function openSpecification({ newCalculation: startFresh = false } = {}) {
    const { active, example } = globalThis.ServicePilotProposalReview?.consultationState() ?? {};
    newCalculation = startFresh;
    startNew.hidden = startFresh || !active || example;
    destination.textContent = startFresh
      ? "Импорт в новый расчёт. Текущий расчёт останется в форме до подтверждения проверенных позиций."
      : example ? "Импорт в учебный пример. Перед переносом проверьте позиции."
        : active ? "Импорт в текущий расчёт. На проверке можно дополнить или заменить список оборудования."
          : "Загрузите спецификацию. Перед переносом выберите базовые системы и поправьте модели, количество и площадки.";
    dialog.showModal();
  }

  for (const button of document.querySelectorAll("[data-import-specification]")) {
    button.addEventListener("click", () => openSpecification());
  }
  startNew.addEventListener("click", () => {
    dialog.close();
    globalThis.ServicePilotProposalReview?.requestNewImport();
  });

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result.split(",")[1]));
      reader.addEventListener("error", () => reject(new Error("Не удалось прочитать файл. Выберите его ещё раз.")));
      reader.readAsDataURL(file);
    });
  }

  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    run?.abort();
    run = undefined;
    submit.disabled = false;
    input.disabled = false;
    startNew.disabled = false;
    form.reset();
    status.textContent = "";
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (run) return;
    const file = input.files[0];
    const extension = file?.name.match(/\.[^.]+$/)?.[0].toLowerCase();
    if (!extensions.includes(extension) || file.size === 0 || file.size > 3 * 1024 * 1024) {
      status.textContent = "Выберите файл из списка поддерживаемых форматов объёмом до 3 МБ.";
      return;
    }
    const controller = new AbortController();
    const startFresh = newCalculation;
    run = controller;
    input.disabled = true;
    submit.disabled = true;
    startNew.disabled = true;
    status.textContent = "AI разбирает спецификацию…";
    try {
      const base64 = await readFile(file);
      controller.signal.throwIfAborted();
      const data = await request("specification", { file: { name: file.name, base64 } }, {
        signal: controller.signal, onRetry: () => { status.textContent = "AI повторяет запрос…"; },
      });
      if (!data.systems.length && !data.components?.length) {
        status.textContent = ["В файле не удалось выделить позиции. Проверьте читаемость или заполните форму вручную.", ...data.questions].join(" ");
        return;
      }
      dialog.close();
      globalThis.ServicePilotProposalReview.open(data, { source: "file", newCalculation: startFresh });
    } catch (error) {
      if (!controller.signal.aborted) {
        status.textContent = error.message === "Некорректное сообщение."
          ? "Содержимое файла не соответствует формату. Попробуйте сохранить его в PDF или XLSX."
          : error.message;
      }
    } finally {
      if (run === controller) {
        run = undefined;
        input.disabled = false;
        submit.disabled = false;
        startNew.disabled = false;
      }
    }
  });
})();
