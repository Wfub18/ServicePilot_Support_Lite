(function (root) {
  const mimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const title = "Предложение по сервисной поддержке ИТ";
  const logo = "iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAABnlBMVEVMaXElY+scVeIfX98lY+okY+okY+okYeYkY+oAVf8kY+olY+skYuokYuslY+olYuslYuoiaOcZZuUkY+okY+skYuolY+slYusmZOckYuskYuslY+smZOskY+smZOsnX+ckYuolY+okYuslY+okY+slY+skYuwjY+k/f/8lY+skZukkYuomZuUkYuolYuokY+wlYuslYuomY+olYewAf/8kY+sjYeolYuolYuokYuskYuslZOojY+kmYer///8lY+uSsfVfjfD2+f5YiPAmZOvz9v5aifDk7P2Kq/SOrvWNrvVQgu/5+/4nZOs+de0saOxrlfG1yvhEee6Pr/Xo7v3l7f14nvMuauxThO9ZiPB0m/Jzm/L7/P/B0/ns8v3r8f1Feu51nfJpk/Fok/HB0vkrZ+xnkvHU4Pu3zPjn7v11nPK2y/jm7f1bivB6oPOGqfTf6PwoZevZ4/vY4/tRgu9XhvBPge/4+v4uaexOgO/X4vvP3ft5n/P8/f/2+P5plPE/de2WtPVymvLt8v1DeO7y9v7p7/13nvP09/4zbexBg+IGAAAAPnRSTlMAZwkI/vnsFdgDy83XpqTMlhYKyJr6nPghz8TOQsNrIJjGatVa6kYkBNoj7RTKWEXFpVdEAlxWo8db61lISTwTeE4AAAAJcEhZcwAAFiUAABYlAUlSJPAAAAJTSURBVFiF7djnUxNBGAfgNyGkkYQuTYpUQUFULCjsC0lISOihiXTsYBcboqCC6H/tXCGcx+7plhk/wO/Tzuzmmdvdy93eC2BJS0246kIp/kNKvVXh+jag5nz3OeRMZ2PguNPTigLxN9uYojMomBK31SnME3UQgz6L4xd3EP1ZqUjierQEc0xIeH0OU2c4zSidXv3+Edr3PxPS7qdrqCAdAHBTBVQJ0KLCQU851CiB0AVhNVAEKhz7xzKxfj2xzJjjwHzwsjtH5heHSTbDi/Mj7LFNkMvs23xNbHkzxBxcBsyu8ajdISQ6zhzOhN5aZnWUhWe80OwPQs3ULCc0SXcISfFB8acsaCrOBQ2xHELecUGrbOguFzTIhga5oD421HcKnZA1Ss7Mpc2HyZf03ExSFNofRcQ1A3qIiKMDgtCE3lzSmst6c0Me+q43HwtCA9rUdoyp3UPEXdGpkeR2YtJc7Ggq8Xz6f25/ShW0rgq6owqKv1QE4QtV0INHiiBc0e8+6Ye/tt7LKl5HWmJ06CNyQq8+UZ1pvlc2In6lX1AaOaHEZ6rz5AMn9Mt4rtqzkEBOaILQEnU4+tEPowdUZ8vpMEo9Hmd+Hlfe3//meDymHthX+u2J7f3twH4ZleQG1KuBXNDmUeF4agG4Cxm0VANAIyrIdQAISFUPjDToxZZLKJ2zxod/iaxTYFYi3EE5p/iwpAE+qWUKXTwq1/jaJa7HZy0guetEnYLsvMxcDYkwDeZ+WRO4Xcn5b/FUX+miVP0AoNwVyfOyP7styb2VH3HVWn/7G2TBvJDvWDDeAAAAAElFTkSuQmCC";
  const encoder = new TextEncoder();
  const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const dateFormatter = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "UTC" });
  const metadataFields = [
    ["Заказчик", "customer", "Укажите наименование заказчика"],
    ["Адресат", "recipient", "Укажите имя адресата"],
    ["Дата", "date", "Укажите дату"],
    ["Город", "city", "Укажите город"],
  ];
  const senderFields = [
    ["Имя отправителя", "sender", "Укажите имя отправителя"],
    ["Должность", "position", "Укажите должность"],
  ];

  function displayFields(fields, metadata) {
    return fields.map(([label, key, placeholder]) => {
      const value = metadata[key];
      const date = key === "date" && value ? new Date(value + "T00:00:00Z") : null;
      const formatted = date && !Number.isNaN(date.valueOf()) ? dateFormatter.format(date) : value;
      return [label, formatted || `[${placeholder}]`];
    });
  }

  const metadataRows = (metadata) => displayFields(metadataFields, metadata);
  const senderRows = (metadata) => displayFields(senderFields, metadata);

  function escapeXml(value) {
    return String(value ?? "").toWellFormed().replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/gu, "")
      .replace(/[&<>"]/gu, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
  }

  function run(text, bold = false) {
    const lines = String(text).split(/\r?\n/u).map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`);
    return `<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}${lines.join("<w:br/>")}</w:r>`;
  }

  function paragraph(text, style = "Normal", properties = "") {
    return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${properties}</w:pPr>${run(text)}</w:p>`;
  }

  function labelAndValue(label, value, keep = false) {
    return `<w:p><w:pPr><w:spacing w:after="55"/>${keep ? "<w:keepNext/>" : ""}</w:pPr>${run(label + "  ", true)}${run(value)}</w:p>`;
  }

  function table(headers, rows, fractions, numeric = []) {
    const width = 9386;
    const columns = fractions.map((fraction) => Math.round(width * fraction));
    columns[0] += width - columns.reduce((total, value) => total + value, 0);
    const allRows = [headers, ...rows];
    const grid = columns.map((size) => `<w:gridCol w:w="${size}"/>`).join("");
    const rowXml = allRows.map((row, i) => {
      const cells = row.map((value, j) => {
        const fill = i === 0 ? "E2F0EC" : i % 2 === 0 ? "F3F8F7" : "FFFFFF";
        const align = numeric.includes(j) ? '<w:jc w:val="right"/>' : "";
        return `<w:tc><w:tcPr><w:tcW w:w="${columns[j]}" w:type="dxa"/><w:shd w:fill="${fill}"/><w:vAlign w:val="top"/></w:tcPr><w:p><w:pPr><w:pStyle w:val="TableText"/>${i === 0 ? "<w:keepNext/>" : ""}${align}</w:pPr>${run(value, i === 0)}</w:p></w:tc>`;
      }).join("");
      return `<w:tr><w:trPr><w:cantSplit/>${i === 0 ? "<w:tblHeader/>" : ""}</w:trPr>${cells}</w:tr>`;
    }).join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="95" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="95" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowXml}</w:tbl>`;
  }

  const drawing = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="367200" cy="367200"/><wp:docPr id="1" name="Логотип ServicePilot" descr="ServicePilot"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="ServicePilot.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="367200" cy="367200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

  function sectionXml(section) {
    let output = paragraph(section.title, "Heading1");
    for (const text of section.paragraphs || []) output += paragraph(text);
    for (const text of section.items || []) {
      output += paragraph(text, "ListParagraph", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    }
    if (section.table) output += table(...section.table);
    for (const text of section.notes || []) output += paragraph(text, "Small");
    return output;
  }

  function documentXml(metadata, sections) {
    const body = [
      `<w:p><w:pPr><w:pStyle w:val="Brand"/><w:keepNext/></w:pPr>${drawing}${run("   ServicePilot", true)}</w:p>`,
      paragraph(title, "Title"),
      ...metadataRows(metadata).map(([label, value]) => labelAndValue(label, value)),
      ...sections.map(sectionXml),
      paragraph("С уважением", "Heading1"),
      paragraph("____________________________   Подпись", "Normal", '<w:keepNext/><w:spacing w:before="680" w:after="120"/>'),
      ...senderRows(metadata).map(([label, value], i) => labelAndValue(label, value, i === 0)),
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1260" w:bottom="1080" w:left="1260" w:header="450" w:footer="450" w:gutter="0"/></w:sectPr>',
    ].join("");
    return `${xmlHeader}<w:document xmlns:w="${word}" xmlns:r="${relationships}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}</w:body></w:document>`;
  }

  const styles = `${xmlHeader}<w:styles xmlns:w="${word}">
    <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="ru-RU"/><w:color w:val="20333B"/></w:rPr></w:rPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="270" w:lineRule="auto"/></w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="Brand"><w:name w:val="Brand"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="145746"/><w:sz w:val="30"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="90" w:after="190"/></w:pPr><w:rPr><w:b/><w:color w:val="153A41"/><w:sz w:val="44"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="110"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="145746"/><w:sz w:val="28"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="Small"><w:name w:val="Small"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="19"/><w:color w:val="425863"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style>
  </w:styles>`;

  const numbering = `${xmlHeader}<w:numbering xmlns:w="${word}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="340"/></w:tabs><w:ind w:left="340" w:hanging="210"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const packageRels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const packageTypes = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const contentTypes = `${xmlHeader}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${packageTypes}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${packageTypes}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${packageTypes}.numbering+xml"/></Types>`;
  const rootRels = `${xmlHeader}<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="word/document.xml"/></Relationships>`;
  const docRels = `${xmlHeader}<Relationships xmlns="${packageRels}"><Relationship Id="rIdStyles" Type="${relationships}/styles" Target="styles.xml"/><Relationship Id="rIdNumbering" Type="${relationships}/numbering" Target="numbering.xml"/><Relationship Id="rIdLogo" Type="${relationships}/image" Target="media/servicepilot.png"/></Relationships>`;

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  // The small OOXML package uses stored ZIP entries, with standard local and central records.
  function zip(files) {
    const entries = Object.entries(files).map(([name, value]) => {
      const path = encoder.encode(name);
      const data = typeof value === "string" ? encoder.encode(value) : value;
      return { path, data, crc: crc32(data) };
    });
    const dataSize = entries.reduce((sum, entry) => sum + 30 + entry.path.length + entry.data.length, 0);
    const directorySize = entries.reduce((sum, entry) => sum + 46 + entry.path.length, 0);
    const output = new Uint8Array(dataSize + directorySize + 22);
    const view = new DataView(output.buffer);
    let offset = 0;
    let directory = dataSize;
    for (const { path, data, crc } of entries) {
      view.setUint32(offset, 0x04034b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 12, 33, true);
      view.setUint32(offset + 14, crc, true);
      view.setUint32(offset + 18, data.length, true);
      view.setUint32(offset + 22, data.length, true);
      view.setUint16(offset + 26, path.length, true);
      output.set(path, offset + 30);
      output.set(data, offset + 30 + path.length);

      view.setUint32(directory, 0x02014b50, true);
      view.setUint16(directory + 4, 20, true);
      view.setUint16(directory + 6, 20, true);
      view.setUint16(directory + 14, 33, true);
      view.setUint32(directory + 16, crc, true);
      view.setUint32(directory + 20, data.length, true);
      view.setUint32(directory + 24, data.length, true);
      view.setUint16(directory + 28, path.length, true);
      view.setUint32(directory + 42, offset, true);
      output.set(path, directory + 46);
      offset += 30 + path.length + data.length;
      directory += 46 + path.length;
    }
    view.setUint32(directory, 0x06054b50, true);
    view.setUint16(directory + 8, entries.length, true);
    view.setUint16(directory + 10, entries.length, true);
    view.setUint32(directory + 12, directorySize, true);
    view.setUint32(directory + 16, dataSize, true);
    return output;
  }

  function create(metadata, sections) {
    return zip({
      "[Content_Types].xml": contentTypes,
      "_rels/.rels": rootRels,
      "word/document.xml": documentXml(metadata, sections),
      "word/styles.xml": styles,
      "word/numbering.xml": numbering,
      "word/_rels/document.xml.rels": docRels,
      "word/media/servicepilot.png": Uint8Array.from(atob(logo), (char) => char.charCodeAt(0)),
    });
  }

  const api = { create, mimeType, metadataRows, senderRows, title };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ServicePilotOfferDocx = api;
})(globalThis);
