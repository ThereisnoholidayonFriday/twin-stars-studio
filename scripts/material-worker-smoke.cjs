const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createFolderService } = require('../desktop/folder-service.cjs');
const { createMaterialService } = require('../desktop/material-service.cjs');
(async () => {
  const root = path.resolve('build-cache/material-worker-smoke/' + Date.now());
  const input = path.join(root, 'input');
  await fs.mkdir(input, { recursive: true });
  await fs.writeFile(path.join(input, 'worker.txt'), 'WORKER-FACT-52');
  const folders = createFolderService(root);
  try {
    const linked = await folders.grant(input, 'project-worker');
    const service = createMaterialService(root, folders);
    const result = await service.analyze(linked.id, 'reader', async fragment => fragment.text);
    assert.equal(result.notes[0].note, 'WORKER-FACT-52');
    await folders.manage(linked.id, { action: 'revoke' });
    await assert.rejects(service.prepare(linked.id), /尚未关联/);
    console.log('Skill parsing uses worker grants and rejects revoked folders.');
  } finally { await folders.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
