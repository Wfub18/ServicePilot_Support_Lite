const test = require("node:test");
const assert = require("node:assert/strict");
const { create, mimeType, metadataRows } = require("../public/offer-docx");

function readStoredEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = new Map();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const length = view.getUint16(offset + 26, true);
    const size = view.getUint32(offset + 18, true);
    const data = offset + 30 + length;
    const path = new TextDecoder().decode(bytes.subarray(offset + 30, data));
    entries.set(path, bytes.subarray(data, data + size));
    offset = data + size;
  }
  assert.equal(view.getUint32(offset, true), 0x02014b50);
  assert.equal(view.getUint16(bytes.length - 12, true), entries.size);
  assert.equal(view.getUint32(bytes.length - 6, true), offset);
  return entries;
}

test("Word offer packages an editable document, native table, embedded logo and signature", () => {
  const metadata = { customer: "АО <Меридиан & Ко>", date: "2026-12-10", sender: "Иван Петров", position: "Руководитель сервиса" };
  const sections = [
    { title: "Состав работ", items: ["Мониторинг СХД"] },
    { title: "Экономика", table: [["Вариант", "Стоимость"], [["Контракт", "1 610 000 ₽"]], [.55, .45], [1]] },
  ];
  const entries = readStoredEntries(create(metadata, sections));
  const read = (name) => new TextDecoder().decode(entries.get(name));
  assert.equal(mimeType, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.match(read("[Content_Types].xml"), /document\.main\+xml/);
  assert.match(read("word/_rels/document.xml.rels"), /media\/servicepilot\.png/);
  assert.deepEqual([...entries.get("word/media/servicepilot.png").subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const document = read("word/document.xml");
  assert.match(document, /АО &lt;Меридиан &amp; Ко&gt;/);
  assert.match(document, /\[Укажите имя адресата\]/);
  assert.match(document, /Мониторинг СХД/);
  assert.match(document, /<w:tblHeader\/>/);
  assert.match(document, /1 610 000 ₽/);
  assert.match(document, /Подпись.*Иван Петров.*Руководитель сервиса/);
  assert.equal(metadataRows(metadata).find(([name]) => name === "Дата")[1], "10 декабря 2026 г.");
});
