const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const sendButton = document.querySelector("#send-button");
const messagesElement = document.querySelector("#messages");
const newConversationButton = document.querySelector("#new-conversation-button");
const initialGreeting = messagesElement.firstElementChild.cloneNode(true);

const ERROR_MESSAGE = "Сейчас не удалось получить ответ. Пожалуйста, попробуйте ещё раз.";
const WAITING_MESSAGE = "Получаю ответ…";
const RETRYING_MESSAGE = "Связь нестабильна, повторяю запрос…";
const conversation = [];
let isSending = false;
let requestId = 0;
let activeController = null;

function startNewConversation() {
  // Invalidate first: an aborted request must never affect the next dialogue.
  requestId += 1;
  activeController?.abort();
  activeController = null;
  conversation.length = 0;
  messagesElement.replaceChildren(initialGreeting.cloneNode(true));
  messagesElement.scrollTo({ top: 0, behavior: "instant" });
  input.value = "";
  resizeInput();
  setSending(false);
  input.focus();
}

function scrollToLatest() {
  messagesElement.scrollTo({
    top: messagesElement.scrollHeight,
    behavior: "smooth",
  });
}

function createMessage(role, text, options = {}) {
  const article = document.createElement("article");
  const isUser = role === "user";
  article.className = `message ${isUser ? "user-message" : "assistant-message"}`;

  if (options.error) {
    article.classList.add("error-message");
  }

  if (!isUser) {
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "SP";
    article.append(avatar);
  }

  const content = document.createElement("div");
  content.className = "message-content";

  const author = document.createElement("span");
  author.className = "message-author";
  author.textContent = isUser ? "Вы" : "AI-администратор";

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = isUser ? text : text.replaceAll("**", "");

  content.append(author, bubble);
  if (!isUser && options.summary) content.append(createCopyActions(options.summary));
  article.append(content);
  messagesElement.append(article);
  scrollToLatest();

  return article;
}

function createCopyActions(text, {
  buttonLabel = "Скопировать резюме",
  fieldLabel = "Резюме для ручного копирования",
  successMessage = "Резюме скопировано.",
  fallbackMessage = "Резюме выделено. Скопируйте его из поля.",
  showText = false,
} = {}) {
  const actions = document.createElement("div");
  actions.className = "summary-actions";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "copy-summary-button";
  copy.textContent = buttonLabel;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const manual = document.createElement("textarea");
  manual.setAttribute("aria-label", fieldLabel);
  manual.rows = 5;
  manual.readOnly = true;
  manual.value = text;
  manual.hidden = !showText;
  copy.addEventListener("click", async () => {
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(text);
      manual.hidden = !showText;
      status.textContent = successMessage;
    } catch {
      manual.hidden = false;
      manual.focus();
      manual.select();
      status.textContent = fallbackMessage;
    }
  });
  actions.append(copy, status, manual);
  return actions;
}

function setupEquipmentRequest(dialog) {
  const equipmentForm = dialog.querySelector("#equipment-form");
  const positions = dialog.querySelector("#equipment-positions");
  const addButton = dialog.querySelector("#add-equipment-position");
  const result = dialog.querySelector("#equipment-result");
  const template = document.querySelector("#equipment-position-template");

  function updatePositions() {
    Array.from(positions.children).forEach((position, index) => {
      position.querySelector("legend").textContent = `Позиция ${index + 1}`;
      const removeButton = position.querySelector("[data-remove-position]");
      removeButton.hidden = positions.children.length === 1;
      removeButton.setAttribute("aria-label", `Удалить позицию ${index + 1}`);
    });
    result.replaceChildren();
  }

  function addPosition() {
    const position = template.content.firstElementChild.cloneNode(true);
    position.querySelector("[data-remove-position]").addEventListener("click", () => {
      const next = position.nextElementSibling || position.previousElementSibling;
      position.remove();
      updatePositions();
      next.querySelector("input").focus();
    });
    positions.append(position);
    updatePositions();
    return position;
  }

  addPosition();
  addButton.addEventListener("click", () => addPosition().querySelector("input").focus());
  document.querySelector("#open-equipment-request").addEventListener("click", () => dialog.showModal());
  dialog.querySelector("#close-equipment-request").addEventListener("click", () => dialog.close());

  equipmentForm.addEventListener("input", (event) => {
    event.target.setCustomValidity("");
    result.replaceChildren();
  });

  equipmentForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const invalidField = Array.from(equipmentForm.querySelectorAll("[required]")).find((field) =>
      !field.value.trim() || (field.type === "number" && !Number.isSafeInteger(field.valueAsNumber)));
    if (invalidField) {
      invalidField.setCustomValidity(invalidField.type === "number"
        ? "Укажите целое количество оборудования."
        : "Заполните это поле.");
      invalidField.reportValidity();
      return;
    }

    const data = new FormData(equipmentForm);
    const manufacturers = data.getAll("manufacturer");
    const models = data.getAll("model");
    const quantities = data.getAll("quantity");
    const items = manufacturers.map((manufacturer, index) =>
      `${index + 1}. ${manufacturer.trim()} ${models[index].trim()} — ${Number(quantities[index])} шт.`);
    const supportStatus = data.get("supportStatus").trim();
    const text = [
      "Заявка на поддержку оборудования",
      `Город или площадка: ${data.get("location").trim()}`,
      "Оборудование:",
      ...items,
      `Текущая гарантия или контракт: ${supportStatus || "требуется уточнить"}`,
      `Требуемые условия поддержки (SLA): ${data.get("sla").trim()}`,
      "Следующий шаг: передать заявку менеджеру для оценки условий и стоимости.",
    ].join("\n");
    const actions = createCopyActions(text, {
      buttonLabel: "Скопировать заявку",
      fieldLabel: "Подготовленная заявка для менеджера",
      successMessage: "Заявка скопирована.",
      fallbackMessage: "Заявка выделена. Скопируйте её из поля.",
      showText: true,
    });
    result.replaceChildren(actions);
    actions.querySelector("button").focus();
  });
}

function createStatusMessage(text) {
  const status = document.createElement("div");
  status.className = "status-message";
  status.setAttribute("role", "status");

  const bubble = document.createElement("div");
  bubble.className = "status-bubble";

  const dots = document.createElement("span");
  dots.className = "status-dots";
  dots.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 3; index += 1) {
    dots.append(document.createElement("span"));
  }

  const label = document.createElement("span");
  label.className = "status-text";
  label.textContent = text;

  bubble.append(dots, label);
  status.append(bubble);
  messagesElement.append(status);
  scrollToLatest();

  return { status, label };
}

async function readChatEvents(response, onEvent, signal) {
  if (!response.body) {
    throw new Error("Streaming response is unavailable");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const cancelReader = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancelReader, { once: true });
  try {
    signal.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      buffer += decoder.decode(value, { stream: !done });

      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.trim()) onEvent(JSON.parse(line));
      }

      if (done) break;
    }

    if (buffer.trim()) onEvent(JSON.parse(buffer));
  } finally {
    signal.removeEventListener("abort", cancelReader);
    reader.releaseLock();
  }
}

function resizeInput() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
}

function setSending(value) {
  isSending = value;
  input.disabled = value;
  sendButton.disabled = value;
  sendButton.setAttribute("aria-busy", String(value));
}

async function sendMessage(text) {
  const id = ++requestId;
  const controller = new AbortController();
  activeController = controller;
  const isCurrent = () => id === requestId;
  conversation.push({ role: "user", content: text });
  createMessage("user", text);
  const { status: statusMessage, label: statusText } = createStatusMessage(WAITING_MESSAGE);
  setSending(true);

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: conversation.slice(-24) }),
      signal: controller.signal,
    });
    if (!isCurrent()) {
      await response.body?.cancel().catch(() => {});
      return;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Chat request failed");
    }

    let reply = "";
    let summary = "";
    let requestError = "";
    await readChatEvents(response, (event) => {
      if (!isCurrent()) return;
      if (event.type === "status" && event.status === "retrying") {
        statusText.textContent = RETRYING_MESSAGE;
        scrollToLatest();
      } else if (event.type === "reply" && typeof event.reply === "string") {
        reply = event.reply.trim();
        summary = typeof event.summary === "string" ? event.summary.trim() : "";
      } else if (event.type === "error") {
        requestError = event.error || ERROR_MESSAGE;
      }
    }, controller.signal);

    if (!isCurrent()) return;

    if (requestError || !reply) {
      throw new Error(requestError || "Empty API response");
    }

    statusMessage.remove();
    conversation.push({ role: "assistant", content: reply });
    createMessage("assistant", reply, { summary });
  } catch (error) {
    if (!isCurrent()) return;
    console.error("Chat request failed:", error);
    statusMessage.remove();
    createMessage("assistant", ERROR_MESSAGE, { error: true });
  } finally {
    if (isCurrent()) {
      activeController = null;
      setSending(false);
      input.focus();
    }
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSending) return;

  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  resizeInput();
  await sendMessage(text);
});

input.addEventListener("input", resizeInput);
newConversationButton.addEventListener("click", startNewConversation);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

const equipmentDialog = document.querySelector("#equipment-request");
if (equipmentDialog) setupEquipmentRequest(equipmentDialog);
input.focus();
