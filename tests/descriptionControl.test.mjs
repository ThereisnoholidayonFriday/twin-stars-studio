import { expect, it } from "vitest";
import { hash } from "../desktop/service-storage.cjs";
import {
  resolveProductDescription,
  descriptionRecords,
} from "../desktop/description-control.cjs";
import { normalizeControlEnvelope } from "../desktop/source-control-envelope.cjs";
import {
  recoverSourcePage,
  recoverSavedSourcePage,
} from "../desktop/source-reference-recovery.cjs";
import { mergePages } from "../desktop/control-pages.cjs";

function fixture({
  category = "10ft 悬臂式庭院遮阳伞（Offset Patio Umbrella）",
  candidate = "悬臂式庭院遮阳伞（Offset/Cantilever Patio Umbrella，伞面 10 ft）",
  original = "Product: ITEM-01 | Brand: BRAND-01\n10ft 悬臂式庭院遮阳伞\nHeavy Duty Offset Cantilever Design\n伞面的直径：10 ft\n对手：Traditional Center-Pole Umbrella",
  role = "requirements",
} = {}) {
  const row = {
    id: "SRC-original",
    kind: "original_text",
    materialRole: role,
    text: original,
    sourceStart: 0,
    sourceEnd: original.length,
    start: 0,
    end: original.length,
    textHash: hash(original),
    fileSha256: hash("original-file"),
    folderId: "folder",
    relativePath: "requirements.txt",
  };
  const packets = [{ id: "packet", records: [row] }],
    records = descriptionRecords(packets);
  const source = {
    path: "inputs/evidence/packet.json",
    locator: row.id,
    quote: original.split("\n")[0],
  };
  const identity = { product_id: "ITEM-01", brand_id: "BRAND-01" };
  const prior = {
    ...identity,
    product_category: category,
    facts: [{ fact_id: "F1", text: source.quote, evidence: [source] }],
  };
  const incoming = {
    ...identity,
    product_category: candidate,
    facts: [{ fact_id: "F2", text: source.quote, evidence: [source] }],
  };
  return {
    prior,
    incoming,
    records,
    packets,
    run: () =>
      resolveProductDescription(
        incoming.product_category,
        prior.product_category,
        { prior, incoming, records },
      ),
  };
}

it("retains the primary label and audits a new source-attested bilingual description without changing facts", () => {
  const f = fixture(),
    before = structuredClone(f.incoming),
    result = normalizeControlEnvelope(
      { product_master: f.incoming },
      { product_master: f.prior },
      { descriptionRecords: f.records },
    );
  expect(f.incoming).toEqual(before);
  expect(result.result.product_master.facts).toEqual(before.facts);
  expect(result.result.product_master.product_category).toBe(
    f.prior.product_category,
  );
  const proof = result.repairs[0].variant;
  expect(proof).toMatchObject({
    disposition: "source-attested-description-variant",
    semanticEquivalence: "not_inferred",
    bodyChanged: false,
  });
  expect(proof.proofs.map((p) => p.reason)).toEqual([
    "same-product-and-brand",
    "measurement-label:伞面",
    "source-attested-compound:offset/cantilever",
  ]);
  for (const p of proof.proofs) {
    const row = f.records.find((r) => r.id === p.source_id);
    expect(row.text.slice(p.start, p.end)).toBe(p.quote);
    expect(p.textHash).toBe(hash(row.text));
  }
});

it("uses the same generic evidence rule for another product category instead of a two-string allowlist", () => {
  const f = fixture({
    category: "120cm 电动坐站桌（Electric Desk）",
    candidate: "电动坐站桌（Electric/Motorized Desk，桌面 120 cm）",
    original:
      "Product: ITEM-01 | Brand: BRAND-01\nElectric Motorized Desk\n桌面宽度：120 cm",
  });
  expect(f.run().disposition).toBe("source-attested-description-variant");
});

it.each([
  ["10 ft Offset Umbrella", "10FT (OFFSET UMBRELLA)"],
  ["10ft 悬臂式伞", "悬臂式伞，10 feet"],
  ["1000 cm Desk", "1,000.0 cm desk"],
  ["10英尺 悬臂式伞", "10 ft 悬臂式伞"],
  ["１０ｆｔ 悬臂式伞", "10 ft 悬臂式伞"],
])(
  "accepts quantity spelling/formatting without semantic substitutions (%s)",
  (category, candidate) => {
    const f = fixture({ category, candidate });
    expect(f.run().disposition).toBe("format-only");
  },
);

it.each([
  "12ft 悬臂式庭院遮阳伞（Offset Patio Umbrella）",
  "10m 悬臂式庭院遮阳伞（Offset Patio Umbrella）",
  "−10ft 悬臂式庭院遮阳伞（Offset Patio Umbrella）",
  "10ft 悬臂式庭院遮阳伞 200lb（Offset Patio Umbrella）",
  "悬臂式庭院遮阳伞（Offset Patio Umbrella）",
])(
  "blocks attribute changes or missing protected quantities: %s",
  (candidate) => {
    expect(fixture({ candidate }).run).toThrowError(
      expect.objectContaining({
        code: "CONTROL_DESCRIPTION_ATTRIBUTE_CONFLICT",
      }),
    );
  },
);
it("does not lose integer precision or ignore changed mathematical constraints", () => {
  expect(
    fixture({
      category: "9007199254740992 cm product",
      candidate: "9007199254740993 cm product",
    }).run,
  ).toThrow("数值");
  for (const prefix of [">", "≥", "±", "~"])
    expect(
      fixture({
        category: "10ft umbrella",
        candidate: prefix + "10ft umbrella",
      }).run,
    ).toThrow("描述");
});

it.each([
  "10ft 中柱式庭院遮阳伞（Center Pole Patio Umbrella）",
  "10ft 非悬臂式庭院遮阳伞（Offset Patio Umbrella）",
  "10ft 悬臂式庭院遮阳伞（Offset/Center Pole Patio Umbrella）",
  "10ft 防水悬臂式庭院遮阳伞（Offset Patio Umbrella）",
  "悬臂式庭院遮阳伞（Offset/Cantilever Patio Umbrella，底座 10 ft）",
])(
  "does not swallow structural, negated, unsupported or wrong-part descriptions: %s",
  (candidate) => {
    expect(fixture({ candidate }).run).toThrowError(
      expect.objectContaining({ code: "CONTROL_DESCRIPTION_REVIEW_REQUIRED" }),
    );
  },
);

it.each([
  "reference",
  "training",
  "different-file",
  "corrupted",
  "no-identity",
  "observation-only",
  "no-current-citation",
  "wrong-quote",
  "foreign-product",
  "foreign-brand",
  "negated-compound",
])(
  "requires trustworthy original evidence and matching identity: %s",
  (mode) => {
    const f = fixture();
    if (["reference", "training"].includes(mode))
      f.records[0].materialRole = mode;
    if (mode === "different-file")
      (f.records.push({
        ...f.records[0],
        id: "SRC-other",
        fileSha256: hash("other"),
        text: "Offset Cantilever\n伞面 10ft",
      }),
        (f.records[0].text = "Product: ITEM-01 | Brand: BRAND-01"),
        (f.records[0].textHash = hash(f.records[0].text)));
    if (mode === "corrupted") f.records[0].textHash = hash("tampered");
    if (mode === "no-identity")
      ((f.records[0].text = f.records[0].text.replace("BRAND-01", "OTHER")),
        (f.records[0].textHash = hash(f.records[0].text)));
    if (mode === "observation-only") f.records[0].kind = "observation";
    if (mode === "no-current-citation") f.incoming.facts = [];
    if (mode === "wrong-quote")
      f.incoming.facts[0].evidence[0].quote = "not in source";
    if (mode === "foreign-product") f.incoming.product_id = "OTHER";
    if (mode === "foreign-brand") f.incoming.brand_id = "OTHER";
    if (mode === "negated-compound")
      ((f.records[0].text = f.records[0].text.replace(
        "Heavy Duty Offset Cantilever Design",
        "Not Offset Cantilever Design",
      )),
        (f.records[0].textHash = hash(f.records[0].text)));
    expect(f.run).toThrowError(
      expect.objectContaining({ code: "CONTROL_DESCRIPTION_REVIEW_REQUIRED" }),
    );
  },
);

it("keeps evidence-bound variants through saved overlays and pending restart without new reservations", async () => {
  const f = fixture(),
    prior = { product_master: f.prior },
    response = {
      product_master: f.incoming,
      _page: { complete: false, next: "remaining" },
      _coverage: [],
    },
    context = { entries: [], records: [] };
  let pending;
  const args = {
    response,
    prior,
    packets: f.packets,
    context,
    binding: "original",
    persist: async (value) => {
      pending = JSON.parse(JSON.stringify(value));
    },
    reserve: async () => {
      throw Error("No reservations");
    },
    request: async () => {
      throw Error("No calls");
    },
  };
  const first = await recoverSourcePage(args),
    original = hash(pending.working);
  expect(await recoverSourcePage({ ...args, pending })).toEqual(first);
  expect(hash(pending.working)).toBe(original);
  expect(pending.working).toEqual(response);
  const saved = { result: { product_master: f.incoming }, coverage: [] };
  const savedHash = hash(saved),
    overlay = recoverSavedSourcePage(saved, f.packets, context, prior);
  expect(hash(saved)).toBe(savedHash);
  expect(overlay.result.product_master.product_category).toBe(
    f.prior.product_category,
  );
  expect(overlay.envelopeRepairs[0].variant.proofs.length).toBe(3);
  expect(mergePages(prior, first.authored).product_master.facts).toHaveLength(
    2,
  );
});

it("never turns same-ID text, status or source conflicts into an accepted wording variant", async () => {
  const f = fixture();
  for (const field of ["text", "origin", "status", "evidence"]) {
    const before = {
        fact_id: "F",
        text: "Original 10 ft",
        origin: "user_document",
        status: "proposed",
        evidence: [{ source_id: "SRC-A" }],
      },
      after = {
        ...before,
        [field]: field === "evidence" ? [{ source_id: "SRC-B" }] : "changed",
      };
    expect(() =>
      mergePages({ facts: [before] }, { facts: [after] }),
    ).toThrowError(
      expect.objectContaining({
        code: "CONTROL_RECORD_CONFLICT",
        referenceRecovery: true,
        details: expect.objectContaining({ changedFields: [field] }),
      }),
    );
  }
});

it("does not borrow a compound or measurement from another product section in the same file", () => {
  const f = fixture({
    original:
      "Product: ITEM-01 | Brand: BRAND-01\n10ft Offset Patio Umbrella\nProduct: ITEM-02 | Brand: BRAND-02\nHeavy Duty Offset Cantilever Design\n伞面的直径：10 ft",
  });
  expect(f.run).toThrowError(
    expect.objectContaining({ code: "CONTROL_DESCRIPTION_REVIEW_REQUIRED" }),
  );
});

it("does not mistake an earlier part noun on the same original line for the measured part", () => {
  const f = fixture({
    candidate:
      "悬臂式庭院遮阳伞（Offset/Cantilever Patio Umbrella，底座 10 ft）",
    original:
      "Product: ITEM-01 | Brand: BRAND-01\nHeavy Duty Offset Cantilever Design\n给出底座的伞面的直径 10 ft，底座长宽 2.62 ft",
  });
  expect(f.run).toThrowError(
    expect.objectContaining({ code: "CONTROL_DESCRIPTION_REVIEW_REQUIRED" }),
  );
});

it("handles natural Chinese measurement labels without artificial spaces", () => {
  const f = fixture({
    candidate: "悬臂式庭院遮阳伞（Offset/Cantilever Patio Umbrella，伞面10ft）",
  });
  expect(f.run().disposition).toBe("source-attested-description-variant");
});
