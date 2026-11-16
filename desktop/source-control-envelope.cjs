const { isDeepStrictEqual } = require("node:util");

// Source pages append records. The first accepted page owns the product header;
// subsequent pages cannot replace it with a blank brand or a shorter category.
// Preserve the received values in the audit, never change any record body.
function normalizeSourceEnvelope(bundle, prior = {}) {
  const result = structuredClone(bundle),
    repairs = [];
  for (const key of ["brand_id", "product_category"]) {
    const before = result.product_master?.[key],
      owner = prior.product_master?.[key];
    if (
      before === undefined ||
      owner === undefined ||
      isDeepStrictEqual(before, owner)
    )
      continue;
    if (
      typeof before !== "string" ||
      typeof owner !== "string" ||
      !owner.trim() ||
      (key === "brand_id" && before.trim())
    )
      continue;
    result.product_master[key] = owner;
    repairs.push({
      rule: "first-page-product-header",
      role: "product_master",
      field: key,
      before,
      after: owner,
    });
  }
  return { result, repairs };
}

module.exports = { normalizeSourceEnvelope };
