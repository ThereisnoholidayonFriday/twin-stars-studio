const { hash } = require("./service-storage.cjs");
const { verifySourceQuotes } = require("./evidence-package.cjs");
const { graphOptions } = require("./source-reference-recovery.cjs");
const VERSION = "studio-source-control-adapter-1";

// Keep the pinned Max program unchanged. Translate verified software citations
// into its named evidence format, preserving the complete original in the audit.
async function adaptSourceControls(bundle, packets, context, write) {
  const records = packets.flatMap((packet) => packet.records),
    options = graphOptions(packets, false, context);
  verifySourceQuotes(structuredClone(bundle), records, options);
  const result = structuredClone(bundle),
    changes = [],
    product = result.product_master;
  const sources = (product.evidence_sources ||= []),
    used = new Set(
      [
        ...sources.map((row) => row.evidence_id),
        ...(product.evidence_views || []).map((row) => row.view_id),
        ...records.map((row) => row.id),
      ].filter(Boolean),
    );
  const newId = (value) => {
    const id = "STUDIO-EVID-" + hash(value).slice(0, 24);
    if (used.has(id)) throw new Error("证据适配 ID 冲突，不能覆盖已有来源");
    used.add(id);
    return id;
  };
  for (const row of sources)
    if (!row.evidence_id) {
      row.evidence_id = newId(row);
      changes.push({
        rule: "catalog-id",
        evidence_id: row.evidence_id,
        source_id: row.source_id || row.locator,
      });
    }
  for (const [role, collection, idKey] of [
    ["requirements", "requirements", "requirement_id"],
    ["copy_master", "entries", "copy_id"],
    ["product_master", "facts", "fact_id"],
  ]) {
    for (const row of result[role]?.[collection] || [])
      if (row.origin === "user_request") {
        row.origin = "user_message";
        changes.push({
          rule: "user-origin-alias",
          role,
          id: row[idKey],
          before: "user_request",
          after: "user_message",
        });
      }
  }
  for (const [role, collection, idKey] of [
    ["requirements", "requirements", "requirement_id"],
    ["copy_master", "entries", "copy_id"],
  ])
    for (const row of result[role]?.[collection] || []) {
      if (row.status === "approved") {
        // A model-authored legacy status is not a user approval. Re-enter the
        // existing explicit outline gate instead of promoting it to confirmed.
        row.status = "proposed";
        changes.push({
          rule: "unbound-approval-to-proposal",
          role,
          id: row[idKey],
          before: "approved",
          after: "proposed",
        });
      }
    }
  const named = new Set([
    ...sources.map((row) => row.evidence_id),
    ...(product.evidence_views || []).map((row) => row.view_id),
  ]);
  const projected = new Map(
    sources
      .filter(row => row.source && row.evidence_id === 'STUDIO-EVID-' + hash(row.source).slice(0, 24) && row.path?.startsWith('inputs/studio-evidence/') && row.sha256)
      .map(row => [hash(row.source), row.evidence_id]),
  );
  for (const fact of product.facts || []) {
    // A quoted user/document source is the original contract's explicit route
    // for supplied content. Only copy an already validated citation verbatim.
    const candidates = [
      fact.source,
      ...(fact.sources || []),
      ...(fact.evidence || []),
    ].filter(
      (ref) =>
        ref &&
        typeof ref === "object" &&
        ref.quote &&
        records.some(
          (record) =>
            record.id === (ref.source_id || ref.locator) &&
            ["original_text", "user_request"].includes(record.kind),
        ),
    );
    const unique = [
      ...new Map(candidates.map((ref) => [hash(ref), ref])).values(),
    ];
    if (
      !fact.source &&
      ["user_document", "user_message"].includes(fact.origin) &&
      unique.length === 1
    ) {
      fact.source = structuredClone(unique[0]);
      changes.push({
        rule: "quoted-source-projection",
        id: fact.fact_id,
        source: structuredClone(fact.source),
      });
    }
    const requirements = result.requirements?.requirements || [];
    const supplied =
      (!!fact.source?.quote &&
        ["user_document", "user_message"].includes(fact.origin)) ||
      [...(fact.requirement_ids || []), fact.requirement_id].some((id) =>
        requirements.some(
          (r) =>
            r.requirement_id === id &&
            ["user_document", "user_message"].includes(r.origin),
        ),
      ) ||
      requirements.some(
        (r) =>
          ["user_document", "user_message"].includes(r.origin) &&
          typeof fact.text === "string" &&
          fact.text.trim() &&
          r.text?.includes(fact.text),
      );
    if (supplied) continue;
    const original = [
      fact.source,
      ...(fact.sources || []),
      ...(fact.evidence || []),
      ...(fact.evidence_ids || []),
    ].filter(Boolean);
    const converted = [];
    for (const reference of original) {
      if (typeof reference === "string" && named.has(reference)) {
        const node = sources.find((row) => row.evidence_id === reference);
        if (node && (!node.path || !node.sha256)) {
          const originalNode = structuredClone(node),
            key = hash(originalNode);
          const binding = await write(`inputs/studio-evidence/${key}.json`, {
            version: VERSION,
            source: originalNode,
            semanticValidation: "not_performed",
          });
          Object.assign(node, binding, { locator: node.locator || reference });
          if (
            !node.source &&
            !node.sources?.length &&
            !node.evidence?.length &&
            !node.evidence_ids?.length &&
            records.some(
              (row) =>
                row.id === (originalNode.source_id || originalNode.locator),
            )
          ) {
            node.source = { ...originalNode };
            delete node.source.evidence_id;
          }
          changes.push({
            rule: "named-catalog-binding",
            id: reference,
            before: originalNode,
            after: structuredClone(node),
          });
        }
        converted.push(reference);
        continue;
      }
      const key = hash(reference);
      if (!projected.has(key)) {
        const evidence_id = newId(reference);
        const binding = await write(`inputs/studio-evidence/${key}.json`, {
          version: VERSION,
          source: reference,
          semanticValidation: "not_performed",
        });
        sources.push({
          evidence_id,
          ...binding,
          locator: evidence_id,
          source: structuredClone(reference),
        });
        named.add(evidence_id);
        projected.set(key, evidence_id);
      }
      converted.push(projected.get(key));
    }
    const uniqueEvidence = [...new Set(converted)];
    if (JSON.stringify(fact.evidence) !== JSON.stringify(uniqueEvidence)) {
      changes.push({
        rule: "named-evidence-projection",
        id: fact.fact_id,
        before: structuredClone(fact.evidence),
        after: uniqueEvidence,
      });
      fact.evidence = uniqueEvidence;
    }
  }
  verifySourceQuotes(result, records, options);
  return {
    result,
    audit: {
      version: VERSION,
      beforeHash: hash(bundle),
      afterHash: hash(result),
      changes,
      semanticValidation: "not_performed",
      modelCalls: 0,
    },
  };
}

// Called only after the current outline has been explicitly confirmed. This is
// not an intake default or a way to promote model suggestions into user facts.
function confirmSuppliedCopy(bundle, source, scopeVersion, expectedCopyHash) {
  let accepted;
  try {
    accepted = JSON.parse(source?.quote);
  } catch {}
  if (
    source?.type !== "user_message" ||
    !source.reference ||
    !scopeVersion ||
    accepted?.confirmed !== scopeVersion ||
    expectedCopyHash !== hash(bundle.copy_master)
  )
    throw new Error("准确文案确认缺少当前用户操作和方案版本");
  const result = structuredClone(bundle),
    confirmed = [];
  for (const row of result.copy_master?.entries || [])
    if (
      row.status === "proposed" &&
      ["user_document", "user_message"].includes(row.origin)
    ) {
      if (
        !row.source?.quote ||
        !row.source.quote.includes(row.text) ||
        !row.language
      )
        throw new Error("准确文案缺少原句或语言，不能通过方案确认补造");
      row.status = "confirmed";
      confirmed.push({
        copy_id: row.copy_id,
        textHash: hash(row.text),
        source: structuredClone(row.source),
      });
    }
  return {
    result,
    audit: {
      version: VERSION,
      scopeVersion,
      source: structuredClone(source),
      confirmed,
    },
  };
}
module.exports = { VERSION, adaptSourceControls, confirmSuppliedCopy };
