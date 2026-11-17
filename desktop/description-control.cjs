const { hash } = require("./service-storage.cjs");
const { verifySourceQuotes } = require("./evidence-package.cjs");
const VERSION = "source-description-1";
const norm = (s) => s.normalize("NFKC").toLowerCase().replace(/−/g, "-");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const units = {
  feet: "ft",
  foot: "ft",
  英尺: "ft",
  inches: "in",
  inch: "in",
  英寸: "in",
  centimeters: "cm",
  centimeter: "cm",
  厘米: "cm",
  millimeters: "mm",
  millimeter: "mm",
  毫米: "mm",
  meters: "m",
  meter: "m",
  米: "m",
  lbs: "lb",
  pounds: "lb",
  pound: "lb",
  磅: "lb",
  kilograms: "kg",
  kilogram: "kg",
  公斤: "kg",
  千克: "kg",
  grams: "g",
  gram: "g",
  克: "g",
  度: "°",
};
const unitNames = [
  ...Object.keys(units),
  "ft",
  "in",
  "cm",
  "mm",
  "kg",
  "gsm",
  "mph",
  "lb",
  "m",
  "g",
  "%",
  "°",
]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join("|");
const quantityPattern = new RegExp(
  `(?<![a-z\\d])([+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?)\\s*(${unitNames})(?![a-z])`,
  "gu",
);
const decimal = (value) => {
  let [whole, fraction = ""] = value
    .replace(/,/g, "")
    .replace(/^\+/, "")
    .split(".");
  const negative = whole.startsWith("-");
  whole = whole.replace(/^-/, "").replace(/^0+(?=\d)/, "");
  fraction = fraction.replace(/0+$/, "");
  return (
    (negative && (whole !== "0" || fraction) ? "-" : "") +
    whole +
    (fraction ? "." + fraction : "")
  );
};
const unsafeContext =
  /(?:\b(?:not|without|versus|vs|instead|competitor|alternative|reference)\b|不[是含带]|非|对手|竞品|对比|参考)/i;
const identityHeading = (line) =>
  /产品名称|产品型号|\b(?:product(?:\s+(?:name|id|model))?|model)\s*:/i.test(
    line,
  ) && /品牌|\bbrand\s*:/i.test(line);
const stop = (code, reason, before, owner) =>
  Object.assign(new Error("类别描述需要核对：" + reason), {
    category: "validation",
    code,
    referenceRecovery: true,
    details: {
      contract: VERSION,
      role: "product_master",
      field: "product_category",
      before,
      owner,
      reason,
      bodyChanged: false,
    },
  });
function quantities(text) {
  return [...norm(text).matchAll(quantityPattern)].map((m) => ({
    value: decimal(m[1]),
    unit: units[m[2]] || m[2],
    index: m.index,
    end: m.index + m[0].length,
    raw: m[0],
  }));
}
function tokens(text) {
  return (
    norm(text)
      .replace(quantityPattern, " ")
      .match(
        /[a-z]+(?:-[a-z]+)*|[\p{Script=Han}]+|\d+(?:\.\d+)?|[^\s()[\]{},.:;"'，。；：]/gu,
      ) || []
  );
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const signature = (text) =>
  quantities(text).map(({ value, unit }) => value + ":" + unit);
const measurementTail =
  "(?:的?(?:直径|半径|宽度|长度|高度|厚度|重量|容量|尺寸|长|宽|高)|\\s+(?:diameter|radius|width|length|height|thickness|weight|capacity))?";
const labelAtMetric = (line, index, label) =>
  new RegExp(escape(label) + measurementTail + "\\s*[:：]?\\s*$").test(
    norm(line).slice(0, index),
  );
function proof(row, line, offset, reason) {
  return {
    source_id: row.id,
    path: row.packetPath,
    fileSha256: row.fileSha256,
    textHash: row.textHash,
    start: offset,
    end: offset + line.length,
    sourceStart: (row.sourceStart ?? row.start) + offset,
    sourceEnd: (row.sourceStart ?? row.start) + offset + line.length,
    quote: line,
    reason,
  };
}
function lines(rows) {
  return rows.flatMap((row) => {
    let offset = 0;
    return row.text.split("\n").map((line) => {
      const value = { row, line, offset };
      offset += line.length + 1;
      return value;
    });
  });
}
const fileKey = (row) =>
  JSON.stringify([
    row.folderId || "",
    row.relativePath || "",
    row.fileSha256 || "",
  ]);

// Observations may locate an original file, but their wording is never used as
// proof. Only exact cited records, matching file identity and hash-bound original
// text may support a description variant. Reference/training files are excluded.
function originalEvidence(prior, incoming, records, identity) {
  const index = new Map(records.map((row) => [row.id, row]));
  function citedFiles(doc) {
    const files = new Set();
    function visit(value) {
      if (!value || typeof value !== "object") return;
      const id = value.source_id || value.locator,
        row = index.get(id);
      if (
        row &&
        value.path === row.packetPath &&
        (!value.source_id ||
          !value.locator ||
          value.source_id === value.locator) &&
        typeof value.quote === "string" &&
        value.quote.trim()
      ) {
        try {
          verifySourceQuotes(
            {
              requirements: {
                requirements: [
                  { requirement_id: "description-evidence", source: value },
                ],
              },
            },
            records,
          );
          files.add(fileKey(row));
        } catch {
          /* Other validators retain the exact error. */
        }
      }
      for (const child of Object.values(value))
        if (child && typeof child === "object") visit(child);
    }
    visit(doc);
    return files;
  }
  const oldFiles = citedFiles(prior),
    newFiles = citedFiles(incoming);
  const eligible = records.filter(
    (r) =>
      r.kind === "original_text" &&
      ["product", "requirements"].includes(r.materialRole) &&
      oldFiles.has(fileKey(r)) &&
      newFiles.has(fileKey(r)) &&
      /^[a-f0-9]{64}$/.test(r.fileSha256 || "") &&
      hash(r.text) === r.textHash,
  );
  const anchors = [];
  const anchoredFiles = new Set(),
    ambiguousFiles = new Set();
  for (const { row, line, offset } of lines(eligible)) {
    if (line.length > 400 || unsafeContext.test(line) || !identityHeading(line))
      continue;
    const has = (id) =>
      new RegExp(
        "(?<![a-z0-9_-])" + escape(norm(id)) + "(?![a-z0-9_-])",
        "i",
      ).test(norm(line));
    if (has(identity.product_id) && has(identity.brand_id)) {
      anchoredFiles.add(fileKey(row));
      anchors.push(proof(row, line, offset, "same-product-and-brand"));
    } else ambiguousFiles.add(fileKey(row));
  }
  const safe = (row) =>
    anchoredFiles.has(fileKey(row)) && !ambiguousFiles.has(fileKey(row));
  return {
    rows: eligible.filter(safe),
    anchors: anchors.filter(
      (a) => !eligible.some((row) => row.id === a.source_id && !safe(row)),
    ),
  };
}

function resolveProductDescription(
  before,
  owner,
  { prior, incoming, records = [] },
) {
  if (typeof before !== "string" || typeof owner !== "string")
    throw stop("CONTROL_HEADER_TYPE", "描述必须为文本", before, owner);
  const previousTokens = tokens(owner),
    initialTokens = tokens(before);
  if (!same(signature(before), signature(owner)))
    throw stop(
      "CONTROL_DESCRIPTION_ATTRIBUTE_CONFLICT",
      "数值或单位发生变化，不能作为措辞差异合并",
      before,
      owner,
    );
  // Case, Unicode width, punctuation and spacing only; token order is retained.
  if (same(previousTokens, initialTokens))
    return {
      version: VERSION,
      disposition: "format-only",
      before,
      retained: owner,
      proofs: [],
      semanticEquivalence: "not_inferred",
      bodyChanged: false,
    };
  const identity = Object.fromEntries(
    ["product_id", "brand_id"].map((key) => [key, prior[key]]),
  );
  if (
    Object.values(identity).some((v) => typeof v !== "string" || !v.trim()) ||
    Object.entries(identity).some(([k, v]) => incoming[k] !== v)
  )
    throw stop(
      "CONTROL_DESCRIPTION_REVIEW_REQUIRED",
      "缺少一致的产品与品牌身份",
      before,
      owner,
    );
  const evidence = originalEvidence(prior, incoming, records, identity),
    originalLines = lines(evidence.rows),
    proofs = [...evidence.anchors];
  if (!originalLines.length)
    throw stop(
      "CONTROL_DESCRIPTION_REVIEW_REQUIRED",
      "缺少双方引用且包含产品/品牌身份的原文",
      before,
      owner,
    );
  let candidate = norm(before);
  // A newly written measurement label must name the same quantity in an exact
  // original line. It is not inferred from a number occurring elsewhere.
  for (const q of [...quantities(candidate)].reverse()) {
    const prefix = candidate.slice(0, q.index),
      match = prefix.match(
        /(?:^|[（(，,;；])\s*([\p{Script=Han}]{2,12}|[a-z]{2,})\s*[:：]?\s*$/u,
      );
    if (!match) continue;
    const label = match[1],
      start = prefix.lastIndexOf(label);
    const reduced =
      candidate.slice(0, start) + candidate.slice(start + label.length);
    if (
      same(tokens(candidate), previousTokens) ||
      !tokens(reduced).every(
        (t) => previousTokens.includes(t) || t === "/" || /^[a-z-]+$/.test(t),
      )
    )
      continue;
    const witness = originalLines.find(
      ({ line }) =>
        !unsafeContext.test(line) &&
        quantities(line).some(
          (metric) =>
            metric.value === q.value &&
            metric.unit === q.unit &&
            labelAtMetric(line, metric.index, label),
        ),
    );
    if (!witness)
      throw stop(
        "CONTROL_DESCRIPTION_REVIEW_REQUIRED",
        "新增测量部位没有原文支持：" + label,
        before,
        owner,
      );
    proofs.push(
      proof(
        witness.row,
        witness.line,
        witness.offset,
        "measurement-label:" + label,
      ),
    );
    candidate = reduced;
  }
  // Model slash expansions are accepted only when the added qualifier occurs
  // next to an existing term as a plain compound in the SAME cited original.
  // No synonym dictionary, embeddings, global word bag or fuzzy ID matching.
  candidate = candidate.replace(
    /\b([a-z]+)\s*\/\s*([a-z]+)\b/g,
    (full, a, b) => {
      const kept = previousTokens.includes(a)
          ? a
          : previousTokens.includes(b)
            ? b
            : null,
        added = kept === a ? b : a;
      if (!kept || previousTokens.includes(added)) return full;
      const phrase = new RegExp(
        "\\b(?:" +
          escape(a) +
          "\\s+" +
          escape(b) +
          "|" +
          escape(b) +
          "\\s+" +
          escape(a) +
          ")\\b",
        "i",
      );
      const witness = originalLines.find(
        ({ line }) => !unsafeContext.test(line) && phrase.test(norm(line)),
      );
      if (!witness) return full;
      proofs.push(
        proof(
          witness.row,
          witness.line,
          witness.offset,
          "source-attested-compound:" + a + "/" + b,
        ),
      );
      return kept;
    },
  );
  if (!same(tokens(candidate), previousTokens))
    throw stop(
      "CONTROL_DESCRIPTION_REVIEW_REQUIRED",
      "存在无法由原文和原有属性证明的描述变化",
      before,
      owner,
    );
  return {
    version: VERSION,
    disposition: "source-attested-description-variant",
    before,
    retained: owner,
    identity,
    proofs,
    semanticEquivalence: "not_inferred",
    bodyChanged: false,
  };
}
function descriptionRecords(packets) {
  return packets.flatMap((packet) =>
    packet.records.map((row) => ({
      ...row,
      packetPath: `inputs/evidence/${packet.id}.json`,
    })),
  );
}
module.exports = { VERSION, resolveProductDescription, descriptionRecords };
