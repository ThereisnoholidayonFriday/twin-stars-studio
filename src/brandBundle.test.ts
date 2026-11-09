import { beforeEach, expect, it, vi } from "vitest";
import { createProjectBundle, importProjectBundle } from "./projectBundle";
import { makeProject } from "./data";
import { brandDocumentVersions, brandSummaryOutdated } from "./brandProvenance";
import { readLocalFile, saveLocalFile } from "./localLibrary";
import type { DocumentAsset, Project } from "./types";

vi.mock("./localLibrary", () => ({ readLocalFile: vi.fn(), saveLocalFile: vi.fn(), removeLocalFile: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readLocalFile).mockResolvedValue(new Blob(["orig bytes"]));
  vi.mocked(saveLocalFile).mockResolvedValue({ storageKey: "new-machine-key", name: "Brand.pdf", type: "application/pdf", size: 10, createdAt: "2026-11-09T00:00:00Z" });
});

function fixture(): Project {
  const document: DocumentAsset = { id: "manual", name: "Brand.pdf", size: 10, type: "application/pdf", status: "parsed", content: "Use 24 pt", storageKey: "original-v1" };
  const versions = brandDocumentVersions([document]);
  const sources = { modelId: "reader", generatedAt: "2026-11-09T00:00:00Z", sourceDocumentIds: [document.id], sourceVersions: versions };
  return { ...makeProject("Brand", "fine", false), brandProfileVersion: 3, brandDocuments: [document], brandSummary: { ...sources, sectionSources: { layout: sources }, warnings: [], rules: [{ id: "rule", section: "layout", origin: "document", text: "Use 24 pt", sources: [{ documentId: document.id, documentName: document.name, sourceId: "manual:text:0", version: versions.manual, storageKey: document.storageKey, kind: "text", locator: "文字 1–9", quote: "Use 24 pt" }] }] } };
}

it("restores verified bundled manual bytes and rebinds matching source versions without repeating AI analysis", async () => {
  const source = fixture();
  const bundle = await createProjectBundle(source);
  const { project } = await importProjectBundle(new File([bundle.bytes], "Brand.zip"));
  expect(project.brandProfileVersion).toBe(3);
  expect(project.brandSummary!.rules![0].sources[0].storageKey).toBe("new-machine-key");
  expect(brandSummaryOutdated(project.brandDocuments!, project.brandSummary)).toBe(false);
  expect(project.brandSummary!.sectionSources!.layout!.sourceVersions).toEqual(brandDocumentVersions(project.brandDocuments!));
  expect(source.brandSummary!.rules![0].sources[0].storageKey).toBe("original-v1");
});

it("does not relabel old citations as a replacement manual that happens to have the same name and id", async () => {
  const source = fixture();
  source.brandDocuments![0] = { ...source.brandDocuments![0], storageKey: "original-v2", content: "Use 32 pt" };
  const bundle = await createProjectBundle(source);
  const { project } = await importProjectBundle(new File([bundle.bytes], "Brand.zip"));
  expect(project.brandDocuments![0].storageKey).toBe("new-machine-key");
  expect(project.brandSummary!.rules![0].sources[0].storageKey).toBeUndefined();
  expect(project.brandSummary!.rules![0].sources[0].quote).toBe("Use 24 pt");
  expect(brandSummaryOutdated(project.brandDocuments!, project.brandSummary)).toBe(true);
});

it("keeps summary provenance unverified when the original file was missing from the bundle", async () => {
  vi.mocked(readLocalFile).mockResolvedValue(null);
  const bundle = await createProjectBundle(fixture());
  const { project, missing } = await importProjectBundle(new File([bundle.bytes], "Brand.zip"));
  expect(missing).toEqual(["brandDocuments: Brand.pdf"]);
  expect(saveLocalFile).not.toHaveBeenCalled();
  expect(project.brandSummary!.rules![0].sources[0].storageKey).toBeUndefined();
  expect(brandSummaryOutdated(project.brandDocuments!, project.brandSummary)).toBe(true);
});
