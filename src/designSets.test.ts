import { describe, expect, it } from "vitest";
import { makeProject } from "./data";
import {
  editedSetVersion,
  projectSets,
  queueDesignSet,
  selectDirections,
  setTaskStatus,
  tickDesignQueue,
} from "./designSets";
import { createProjectCopy } from "./projectMode";
import { createProjectExport, validateImportedProject } from "./utils";
function fixture() {
  const p = makeProject("分组测试", "set", true);
  Object.assign(p, selectDirections(p, ["D1", "D2", "D3"]));
  p.designSets = projectSets(p).map((s) => ({
    ...s,
    sampleAssetId: p.assets[0].id,
    styleConfirmed: true,
  }));
  p.requirements = p.requirements.map((r) => ({ ...r, confirmed: true }));
  return p;
}
describe("scheme and image set ownership", () => {
  it("keeps sets and confirmation when a direction is deselected and selected again", () => {
    const p = fixture(),
      id = p.designSets![1].id;
    Object.assign(p, selectDirections(p, ["D1"]));
    Object.assign(p, selectDirections(p, ["D1", "D2"]));
    expect(p.designSets!.find((s) => s.id === id)?.styleConfirmed).toBe(true);
    expect(p.designSets).toHaveLength(3);
  });
  it("enqueues requirements separately for each set without duplicates", () => {
    const p = fixture();
    p.tasks = queueDesignSet(p, p.designSets![0].id);
    p.tasks = queueDesignSet(p, p.designSets![1].id);
    const count = p.tasks.length;
    p.tasks = queueDesignSet(p, p.designSets![0].id);
    expect(p.tasks).toHaveLength(count);
    expect(new Set(p.tasks.map((t) => t.designSetId)).size).toBe(2);
    expect(p.tasks.every((t) => t.inputAssetId === p.assets[0].id)).toBe(true);
  });
  it("pauses one set while another can continue; completed assets belong only to their set", () => {
    const p = fixture();
    p.tasks = queueDesignSet(p, p.designSets![0].id);
    p.tasks = queueDesignSet(p, p.designSets![1].id);
    p.tasks = setTaskStatus(p.tasks, p.designSets![0].id, "paused");
    for (let i = 0; i < 4; i++) Object.assign(p, tickDesignQueue(p));
    expect(p.tasks[0].status).toBe("paused");
    expect(
      p.tasks.find((t) => t.designSetId === p.designSets![1].id)?.status,
    ).toBe("completed");
    expect(p.designSets![0].assetIds).toHaveLength(0);
    expect(p.designSets![1].assetIds).toHaveLength(1);
  });
  it("invalidates only the edited sample and retains both versions", () => {
    const p = fixture();
    p.designSets![1].sampleAssetId = p.assets[1].id;
    const result = editedSetVersion(
      p.designSets,
      p.assets[0].id,
      "new-version",
    )!;
    expect(result[0].sampleAssetId).toBe("new-version");
    expect(result[0].styleConfirmed).toBe(false);
    expect(result[1].styleConfirmed).toBe(true);
  });
  it("requires confirmed requirements and a selected confirmed sample", () => {
    const p = fixture();
    p.designSets![0].styleConfirmed = false;
    expect(() => queueDesignSet(p, p.designSets![0].id)).toThrow("风格");
    p.designSets![0].styleConfirmed = true;
    p.requirements[0].confirmed = false;
    expect(() => queueDesignSet(p, p.designSets![0].id)).toThrow("逐图需求");
  });
  it("remaps set and image IDs on conversion and preserves a return link to the source", () => {
    const p = fixture(),
      copy = createProjectCopy(p, "canvas");
    expect(copy.linkedWorkbenchId).toBe(p.id);
    expect(copy.designSets![0].id).not.toBe(p.designSets![0].id);
    expect(copy.designSets![0].sampleAssetId).toBe(copy.assets[0].id);
    expect(copy.designSets![0].styleConfirmed).toBe(false);
    const returned = createProjectCopy(copy, "workbench");
    expect(returned.stage).toBe("samples");
    expect(returned.linkedWorkbenchId).toBe(p.id);
    expect(p.designSets![0].styleConfirmed).toBe(true);
  });
  it("round trips set classifications and rejects dangling membership", () => {
    const p = fixture();
    p.participantModelIds = ["model-1"];
    p.competitorLinks = ["https://example.com/shop"];
    p.tasks = queueDesignSet(p, p.designSets![0].id);
    expect(validateImportedProject(createProjectExport(p)).designSets).toEqual(
      p.designSets,
    );
    p.designSets![0].assetIds = ["missing"];
    expect(() => validateImportedProject(createProjectExport(p))).toThrow();
  });
});
