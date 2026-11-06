import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createSkillRegistry } = require('../desktop/skill-registry.cjs');
test('categories persist and removal preserves recovery bytes and source files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'chatstars-skills-'));
  try {
    const file = path.join(root, 'SKILL.md'); await fs.writeFile(file, '---\nname: demo\ndescription: 简短描述\n---\n说明');
    const registry = createSkillRegistry(path.join(root, 'profile'));
    const skill = await registry.importPackage(file), category = await registry.saveCategory({ name: '文案' });
    await registry.categorize({ ...skill, categoryId: category.id });
    const reopened = createSkillRegistry(path.join(root, 'profile'));
    assert.equal((await reopened.list()).find(s => s.id === skill.id).categoryId, category.id);
    await reopened.removeCategory(category); assert.equal((await reopened.list()).find(s => s.id === skill.id).categoryId, undefined);
    await reopened.remove(skill); assert.equal((await reopened.list()).some(s => s.id === skill.id), false);
    assert.equal((await reopened.content(skill, true)).name, 'demo');
    await assert.rejects(reopened.content(skill));
    assert.match(await fs.readFile(file, 'utf8'), /说明/);
    await assert.rejects(reopened.remove({ id: 'twin-stars-agent-max' }));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
