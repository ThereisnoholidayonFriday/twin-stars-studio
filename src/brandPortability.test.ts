import { expect, it } from "vitest";
import { createProjectExport, validateImportedProject } from "./utils";
import { createProjectCopy } from "./projectMode";
import { brandDocumentVersions, brandSummaryOutdated, type BrandRule } from "./brandProvenance";
import { makeProject } from "./data";

function fixture() {
  const project = makeProject("Brand project");
  const document = { id: "manual", name: "Brand.pdf", type: "application/pdf", size: 10, status: "parsed" as const, storageKey: "fixed-original", content: "Use 24 pt" };
  project.brandDocuments = [document];
  project.brandProfileVersion = 4;
  project.brandRuleRevisions = { layout: { text: "User revision", updatedAt: "2026-11-09T00:00:00Z" } };
  const sourceVersions = brandDocumentVersions(project.brandDocuments);
  const rule: BrandRule = { id: "rule", section: "layout", origin: "document", text: "Use 24 pt", sources: [{ sourceId: "manual:text:0", documentId: document.id, documentName: document.name, kind: "text", version: sourceVersions.manual, locator: "文字 1–9", quote: "Use 24 pt", storageKey: document.storageKey, start: 0, end: 9 }] };
  project.brandSummary = { modelId: "model", generatedAt: "2026-11-09T00:00:00Z", sourceDocumentIds: [document.id], sourceVersions, warnings: [], rules: [rule] };
  return project;
}

it("retains pinned brand metadata and quotes while clearing every nested local-file binding on JSON transport", () => {
  const project = fixture();
  const exported = createProjectExport(project);
  expect(exported.project.brandSummary!.rules![0].sources[0].storageKey).toBeUndefined();
  const imported = validateImportedProject(exported);
  expect(imported.brandProfileVersion).toBe(4);
  expect(imported.brandRuleRevisions?.layout?.text).toBe("User revision");
  expect(imported.brandSummary!.rules![0].sources[0].quote).toBe("Use 24 pt");
  expect(brandSummaryOutdated(imported.brandDocuments!, imported.brandSummary)).toBe(true);
  expect(project.brandSummary!.rules![0].sources[0].storageKey).toBe("fixed-original");
});

it("rejects malformed nested provenance and user revision records before UI rendering", () => {
  const exported = createProjectExport(fixture());
  for (const patch of [
    { brandProfileVersion: -1 },
    { brandRuleRevisions: { layout: { text: {}, updatedAt: "2026-11-09T00:00:00Z" } } },
    { brandSummary: { ...exported.project.brandSummary, rules: [{ id: "x", text: "fake" }] } },
    { brandSummary: { ...exported.project.brandSummary, sourceVersions: { manual: {} } } },
  ]) expect(() => validateImportedProject({ ...exported, project: { ...exported.project, ...patch } })).toThrow();
});

it("remaps copied document identity and preserves current or stale provenance correctly", () => {
  const project = fixture();
  const copied = createProjectCopy(project, "canvas");
  expect(copied.brandDocuments![0].id).not.toBe("manual");
  expect(copied.brandSummary!.rules![0].sources[0].documentId).toBe(copied.brandDocuments![0].id);
  expect(copied.brandSummary!.sourceDocumentIds).toEqual([copied.brandDocuments![0].id]);
  expect(brandSummaryOutdated(copied.brandDocuments!, copied.brandSummary)).toBe(false);
  project.brandDocuments![0] = { ...project.brandDocuments![0], storageKey: "replaced" };
  const staleCopy = createProjectCopy(project, "canvas");
  expect(brandSummaryOutdated(staleCopy.brandDocuments!, staleCopy.brandSummary)).toBe(true);
  expect(staleCopy.brandSummary!.rules![0].sources[0].storageKey).toBe("fixed-original");
});

it("remaps pinned folder members to copied project assets without changing original reference ids", () => {
  const project = makeProject("Assets", "fine", true);
  const asset = project.assets[0];
  project.linkedAssetFolderIds = ["folder"];
  project.assetFolderReferences = [{ id: "snapshot", folderId: "folder", folderName: "Source", createdAt: "2026-11-09T00:00:00Z", members: [{ key: "root", sharedAssetId: "shared", projectAssetId: asset.id, version: 1, name: asset.name, fingerprint: "hash" }] }];
  const copy = createProjectCopy(project, "canvas");
  expect(copy.assetFolderReferences![0].members[0].projectAssetId).toBe(copy.assets[0].id);
  expect(copy.assetFolderReferences![0].id).not.toBe("snapshot");
  expect(copy.linkedAssetFolderIds).toEqual(["folder"]);
  expect(project.assetFolderReferences[0].members[0].projectAssetId).toBe(asset.id);
});
