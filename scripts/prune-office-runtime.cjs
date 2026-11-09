// Keep document filters, fonts, locale data and hyphenation. This app only uses
// LibreOffice headlessly: spelling/thesaurus, help and alternate UI icons are unused.
const fs = require('node:fs/promises');
const path = require('node:path');
function unused(relative) {
  const name = path.posix.basename(relative);
  return /^share\/extensions\/dict-[^/]+\//.test(relative) &&
    (/^th_.*\.(dat|idx)$/.test(name) || /\.aff$/.test(name) || (/\.dic$/.test(name) && !/^hyph_/i.test(name))) ||
    /^(help|share\/gallery|share\/template)\//.test(relative) ||
    /^share\/config\/images_.*\.zip$/.test(relative) && name !== 'images_colibre.zip';
}
async function prune(context) {
  const output = await fs.realpath(context.appOutDir);
  const target = path.join(output, 'resources', 'studio-resources', 'runtime', 'libreoffice');
  if (await fs.realpath(target) !== target) throw Error('Refusing to prune a linked runtime directory');
  let removedBytes = 0, removedFiles = 0;
  async function visit(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw Error('Unexpected link in packaged Office runtime');
      const file = path.join(directory, entry.name);
      const relative = path.relative(target, file).split(path.sep).join('/');
      if (relative.startsWith('../') || path.isAbsolute(relative)) throw Error('Runtime path escaped');
      if (entry.isDirectory()) await visit(file);
      else if (unused(relative)) { removedBytes += (await fs.stat(file)).size; await fs.unlink(file); removedFiles++; }
    }
  }
  await visit(target);
  console.log(JSON.stringify({ officeRuntimePruned: true, removedFiles, removedBytes }));
}
module.exports = prune;
module.exports.unused = unused;
