import { expect, it } from "vitest";
import {
  adaptSourceControls,
  confirmSuppliedCopy,
} from "../desktop/source-control-adapter.cjs";
import {
  evidenceRecords,
  evidencePackets,
} from "../desktop/evidence-package.cjs";
import { userSourceContext } from "../desktop/user-source-context.cjs";
import { hash } from "../desktop/service-storage.cjs";

function fixture() {
  const packets = evidencePackets(evidenceRecords([], [], [], "产品是近圆形"));
  const context = userSourceContext(packets, "产品是近圆形"),
    entry = context.entries[0];
  const citation = {
    path: entry.path,
    locator: entry.source_id,
    quote: "近圆形",
  };
  const bundle = {
    product_master: {
      evidence_sources: [
        {
          source_id: entry.source_id,
          locator: entry.source_id,
          path: entry.path,
        },
      ],
      facts: [
        {
          fact_id: "F1",
          origin: "user_request",
          status: "proposed",
          text: "近圆形",
          evidence: [citation],
        },
      ],
    },
    requirements: { requirements: [] },
    copy_master: {
      entries: [
        {
          copy_id: "C1",
          text: "近圆形",
          language: "zh",
          origin: "user_request",
          status: "proposed",
          source: citation,
        },
      ],
    },
  };
  const writes = [];
  const write = async (path, value) => {
    writes.push({ path, value });
    return { path, sha256: hash(value) };
  };
  return { packets, context, citation, bundle, writes, write };
}
it("preserves original IDs, text, quotations and statuses while projecting canonical contract fields", async () => {
  const f = fixture(),
    before = structuredClone(f.bundle);
  const { result, audit } = await adaptSourceControls(
    f.bundle,
    f.packets,
    f.context,
    f.write,
  );
  expect(f.bundle).toEqual(before);
  expect(result.product_master.facts[0]).toEqual({
    ...before.product_master.facts[0],
    origin: "user_message",
    source: f.citation,
  });
  expect(result.copy_master.entries[0]).toEqual({
    ...before.copy_master.entries[0],
    origin: "user_message",
  });
  expect(result.product_master.evidence_sources[0].evidence_id).toMatch(
    /^STUDIO-EVID-/,
  );
  expect(audit).toMatchObject({
    modelCalls: 0,
    semanticValidation: "not_performed",
    beforeHash: hash(before),
  });
  const again = await adaptSourceControls(
    result,
    f.packets,
    f.context,
    f.write,
  );
  expect(again.result).toEqual(result);
  expect(again.audit.changes).toEqual([]);
});
it.each(["object", "named", "raw-catalog", "source", "sources"])(
  "projects verified %s evidence into stable file-bound named references",
  async (kind) => {
    const f = fixture(),
      fact = f.bundle.product_master.facts[0];
    fact.origin = "verified_observation";
    if (kind === 'source' || kind === 'sources') {
      fact[kind] = kind === 'source' ? f.citation : [f.citation];
      fact.evidence = [];
    } else if (kind !== "object") {
      fact.evidence = ["EV1"];
      f.bundle.product_master.evidence_sources = [
        kind === "named"
          ? { evidence_id: "EV1", source: f.citation }
          : { evidence_id: "EV1", ...f.citation },
      ];
    }
    const { result } = await adaptSourceControls(
      f.bundle,
      f.packets,
      f.context,
      f.write,
    );
    expect(
      result.product_master.facts[0].evidence.every(
        (id) => typeof id === "string",
      ),
    ).toBe(true);
    const id = result.product_master.facts[0].evidence[0],
      node = result.product_master.evidence_sources.find(
        (row) => row.evidence_id === id,
      );
    expect(node.path).toMatch(/^inputs\/studio-evidence\//);
    expect(node.sha256).toBeTruthy();
    expect(f.writes).toHaveLength(1);
    expect(
      (await adaptSourceControls(result, f.packets, f.context, f.write)).result,
    ).toEqual(result);
  },
);
it("keeps model-authored approved statuses awaiting explicit user confirmation", async () => {
  const f = fixture();
  f.bundle.copy_master.entries[0].status = "approved";
  f.bundle.requirements.requirements = [
    {
      requirement_id: "R",
      text: "近圆形",
      origin: "user_request",
      status: "approved",
      source: f.citation,
    },
  ];
  const { result, audit } = await adaptSourceControls(
    f.bundle,
    f.packets,
    f.context,
    f.write,
  );
  expect(result.copy_master.entries[0].status).toBe("proposed");
  expect(result.requirements.requirements[0].status).toBe("proposed");
  expect(f.bundle.copy_master.entries[0].status).toBe("approved");
  expect(
    audit.changes.filter((row) => row.rule === "unbound-approval-to-proposal"),
  ).toHaveLength(2);
});
it.each(["quote", "path", "unknown"])(
  "rejects unsafe %s before writing adapters",
  async (kind) => {
    const f = fixture();
    if (kind === "quote") f.citation.quote = "方形";
    if (kind === "path") f.citation.path = "inputs/other.json";
    if (kind === "unknown") f.citation.locator = "SRC-unknown";
    await expect(
      adaptSourceControls(f.bundle, f.packets, f.context, f.write),
    ).rejects.toThrow();
    expect(f.writes).toEqual([]);
  },
);
it("confirms supplied exact copy only with its current explicit outline approval and leaves proposals untouched", () => {
  const f = fixture();
  f.bundle.copy_master.entries[0].origin = "user_message";
  f.bundle.copy_master.entries.push({
    copy_id: "agent",
    origin: "agent_proposal",
    status: "proposed",
    text: "建议",
  });
  const source = {
    type: "user_message",
    reference: "studio-ui:outline:synthetic",
    quote: JSON.stringify({ confirmed: "scope" }),
  };
  const accepted = confirmSuppliedCopy(
    f.bundle,
    source,
    "scope",
    hash(f.bundle.copy_master),
  );
  expect(accepted.result.copy_master.entries.map((row) => row.status)).toEqual([
    "confirmed",
    "proposed",
  ]);
  expect(f.bundle.copy_master.entries[0].status).toBe("proposed");
  expect(accepted.audit.confirmed.map((row) => row.copy_id)).toEqual(["C1"]);
});
it.each([
  "stale-scope",
  "stale-copy",
  "no-operation",
  "no-quote",
  "changed-text",
  "no-language",
])("does not confirm copy with %s", (kind) => {
  const f = fixture();
  f.bundle.copy_master.entries[0].origin = "user_message";
  const source = {
    type: "user_message",
    reference: "studio-ui:outline:synthetic",
    quote: JSON.stringify({ confirmed: "scope" }),
  };
  const expected = hash(f.bundle.copy_master);
  if (kind === "stale-scope")
    source.quote = JSON.stringify({ confirmed: "old" });
  if (kind === "stale-copy") f.bundle.copy_master.entries[0].text = "改写";
  if (kind === "no-operation") delete source.reference;
  if (kind === "no-quote") delete f.bundle.copy_master.entries[0].source.quote;
  if (kind === "changed-text") f.bundle.copy_master.entries[0].text = "方形";
  if (kind === "no-language") delete f.bundle.copy_master.entries[0].language;
  expect(() =>
    confirmSuppliedCopy(
      f.bundle,
      source,
      "scope",
      kind === "stale-copy" ? expected : hash(f.bundle.copy_master),
    ),
  ).toThrow();
});
