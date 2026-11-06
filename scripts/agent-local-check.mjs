import fs from 'node:fs/promises';
import path from 'node:path';
import { createCapabilityAudit } from '../desktop/capability-audit.cjs';
import { createSkillRegistry } from '../desktop/skill-registry.cjs';
// Isolated profile; never reads installed credentials or user project files.
const profile = path.resolve('build-cache', 'agent-local-check');
await fs.mkdir(profile, { recursive: true });
const audit = createCapabilityAudit({ profile, registry: createSkillRegistry(profile), credentials: { list: async () => [] } });
const report = await audit.check();
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.localPassed ? 0 : 1;
