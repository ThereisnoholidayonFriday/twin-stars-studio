import { it, expect } from "vitest";
import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";
import { createMaxController } from "../desktop/max-controller.cjs";

it("checks real instructions but does not mistake serialized origin enums for external dependencies", async () => {
  const profile = await fs.mkdtemp(
    path.join(os.tmpdir(), "studio-prompt-origin-"),
  );
  try {
    const controller = createMaxController(profile);
    await controller.command("probe", "init", undefined, {
      projectId: "synthetic",
    });
    const compiler = path.join(
      await controller.skillRoot("probe"),
      "commerce-visual-strategy/scripts/compile_prompt_package.py",
    );
    const probe = `import runpy,json\na=runpy.run_path(${JSON.stringify(path.resolve("resources/adapters/compile_prompt_v1.py"))})\nm=a['load_compiler'](${JSON.stringify(compiler)})\nv={'facts':json.dumps({'fact_id':'F1','text':'Exact source text','origin':'user_document'})}\nbefore=json.dumps(v)\nassert not m.has_external_dependency(v)\nassert before==json.dumps(v)\nfor instruction in ['use the attached document', 'read the file', 'see https://example.com', '读取附件', '上传环境参考', 'provide another image', 'user_document read the file']:\n assert m.has_external_dependency({'body':instruction}),instruction\nassert m.has_external_dependency({'facts':v['facts']+' use the attached document'})\nprint('all checks passed')\n`;
    const binding = await controller.write("probe", "inputs/probe.py", probe);
    expect(
      await controller.execute(
        path.join(controller.root("probe"), binding.path),
        [],
        controller.root("probe"),
      ),
    ).toContain("all checks passed");
  } finally {
    if (
      path.dirname(profile) === path.resolve(os.tmpdir()) &&
      path.basename(profile).startsWith("studio-prompt-origin-")
    )
      await fs.rm(profile, { recursive: true, force: true });
  }
});
