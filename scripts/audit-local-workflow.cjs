// Offline, read-only replay against a user's material directory and saved run.
// No provider, credentials, network, or production-state mutations are used.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseMaterial } = require('../desktop/local-materials.cjs');
const { parseStructuredJSON } = require('../desktop/structured-json.cjs');
const { verifySourceQuotes, verifyEvidenceCoverage } = require('../desktop/evidence-package.cjs');
const { sourceInventory } = require('../desktop/source-inventory.cjs');
const { inferMaterialRole } = require('../server/materialRole.mjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));

async function main() {
  const [materialDirectory, runDirectory, outputDirectory] = process.argv.slice(2);
  if (!materialDirectory || !runDirectory || !outputDirectory) throw Error('Usage: node scripts/audit-local-workflow.cjs MATERIALS SAVED_RUN OUTPUT');
  const materials = await fs.realpath(materialDirectory), run = await fs.realpath(runDirectory), out = path.resolve(outputDirectory);
  for (const root of [materials, run]) {
    const relative = path.relative(root, out);
    if (!relative || !relative.startsWith('..') && !path.isAbsolute(relative)) throw Error('Audit output must be outside original materials and the production run');
  }
  const report = { offline: true, generatedAt: new Date().toISOString(), files: [], savedResponses: [] };
  async function visit(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name.startsWith('~$')) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(file); continue; }
      if (!entry.isFile()) continue;
      const bytes = await fs.readFile(file), relative = path.relative(materials, file);
      const record = { file: relative, sha256: hash(bytes), bytes: bytes.length, role: inferMaterialRole(relative) || 'other' };
      try {
        const parsed = await parseMaterial(bytes, entry.name, { fullText: true, lazyImages: true });
        Object.assign(record, { parsed: true, textCharacters: parsed.content.length, images: parsed.images.length, imageLocations: parsed.images.filter(image => image.location).length, textLocations: parsed.locations.length, warnings: parsed.warnings, formulaNameErrors: (parsed.content.match(/#NAME\?/g) || []).length, embeddedCellMarkers: (parsed.content.match(/内嵌图片，见/g) || []).length });
      } catch (error) { Object.assign(record, { parsed: false, error: error.message }); }
      report.files.push(record);
    }
  }
  await visit(materials);
  const index = await read(path.join(run, 'inputs/evidence-index.json'));
  const packets = await Promise.all(index.packets.map(async binding => {
    const bytes = await fs.readFile(path.join(run, binding.path));
    if (hash(bytes) !== binding.sha256) throw Error('Saved evidence hash mismatch: ' + binding.path);
    return JSON.parse(bytes);
  }));
  const records = packets.flatMap(packet => packet.records);
  report.evidence = { packets: packets.length, records: records.length, inventory: sourceInventory(packets) };
  for (const name of await fs.readdir(path.join(run, 'checkpoints'))) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const cached = await read(path.join(run, 'checkpoints', name));
    if (!cached.complete || typeof cached.text !== 'string' || !cached.text.includes('"_coverage"')) continue;
    const row = { checkpoint: name, characters: cached.text.length };
    try {
      const { value, repairs } = parseStructuredJSON(cached.text);
      Object.assign(row, { parsed: true, repairs, roles: Object.keys(value), completePage: value._page?.complete });
      try { row.quoteChecks = verifySourceQuotes(value, records).length; }
      catch (error) { row.quoteError = error.message; }
      const covered = new Set((value._coverage || []).map(item => item.source_id));
      const packet = packets.find(packet => packet.records.every(record => covered.has(record.id)));
      if (packet) {
        try { verifyEvidenceCoverage(packet.records, value._coverage, value); row.coverageValid = true; }
        catch (error) { row.coverageError = error.message; }
      }
    } catch (error) { Object.assign(row, { parsed: false, error: error.message }); }
    report.savedResponses.push(row);
  }
  report.summary = { files: report.files.length, parsed: report.files.filter(file => file.parsed).length, imagesExtracted: report.files.reduce((n, file) => n + (file.images || 0), 0), repairedResponses: report.savedResponses.filter(row => row.repairs?.length).length, quoteFailures: report.savedResponses.filter(row => row.quoteError).length };
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'offline-audit.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
