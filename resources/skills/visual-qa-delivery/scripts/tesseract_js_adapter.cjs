#!/usr/bin/env node
// Offline adapter for the Tesseract CLI subset used by run_ocr.py.
// API: https://github.com/naptha/tesseract.js/blob/master/docs/api.md
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] !== '--js-module' || argv[2] !== '--tessdata' || argv[4] !== '--no-download') {
    throw new Error('Explicit local --js-module, --tessdata and --no-download are required');
  }
  const modulePath = fs.realpathSync(argv[1]);
  const tessdata = fs.realpathSync(argv[3]);
  const args = argv.slice(5);
  const files = fs.readdirSync(tessdata);
  if (fs.existsSync(path.join(tessdata, 'script'))) {
    files.push(...fs.readdirSync(path.join(tessdata, 'script')).map(name => `script/${name}`));
  }
  const languages = [...new Set(files.filter(name => /\.traineddata(?:\.gz)?$/.test(name)).map(name => name.replace(/\.traineddata(?:\.gz)?$/, '')))];
  if (args.length === 1 && args[0] === '--list-langs') {
    process.stdout.write(languages.join('\n') + '\n');
    return;
  }
  if (args.length !== 7 || args[1] !== 'stdout' || args[2] !== '-l' || args[4] !== '--psm' || args[6] !== 'tsv') {
    throw new Error('Adapter only supports IMAGE stdout -l LANGUAGE --psm MODE tsv');
  }
  const requested = args[3].split('+');
  if (!requested.every(lang => languages.includes(lang))) throw new Error('Requested local language data is unavailable');
  const gzip = !requested.every(lang => files.includes(`${lang}.traineddata`));
  if (gzip && !requested.every(lang => files.includes(`${lang}.traineddata.gz`))) {
    throw new Error('Language data must use a consistent local compressed or uncompressed format');
  }
  const image = fs.realpathSync(args[0]);
  const { createWorker } = require(modulePath);
  // Local langPath plus cacheMethod:none forces filesystem reads, never CDN fallback.
  const worker = await createWorker(args[3], 1, { langPath: tessdata, cacheMethod: 'none', gzip, logger: () => {} });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: args[5] });
    const { data } = await worker.recognize(image, {}, { tsv: true, text: true });
    if (typeof data.tsv !== 'string') throw new Error('Installed tesseract.js did not return TSV');
    // GetTSVText omits the header that the native CLI renderer adds.
    if (!data.tsv.startsWith('level\t')) process.stdout.write('level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n');
    process.stdout.write(data.tsv);
  } finally {
    await worker.terminate();
  }
}

main().catch(error => { process.stderr.write(String(error.message || error) + '\n'); process.exitCode = 1; });
