// Read-only CPU benchmark of the production render cache. Uses synthetic image
// payloads only; this measures JS work, not raster decoding or UI frame rate.
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compile = async name => ts.transpileModule(await fs.readFile(path.join(root, 'src', name), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const legacy = moduleUrl(await compile('canvasLegacy.ts'));
const renderer = await compile('canvasRendering.ts');
const { createCanvasRenderer } = await import(moduleUrl(renderer.replace(/from ["']\.\/canvasLegacy["']/, `from ${JSON.stringify(legacy)}`)));

const frames = 600;
const largeImages = [1, 2].map(value => 'data:image/png;base64,' + Buffer.alloc(12 * 1024 * 1024, value).toString('base64'));
function sample(nodeCount, large) {
  const render = createCanvasRenderer();
  let inputResolutions = 0;
  const options = {
    nodes: Array.from({ length: nodeCount }, (_, index) => ({ id: `image-${index}`, position: { x: index * 450, y: 0 }, data: { kind: 'image', label: `Image ${index}`, url: large ? largeImages[index % 2] : 'data:image/png;base64,AA==', width: 8192, height: 8192 } })),
    edges: [], assets: [], runStates: {}, connectionTargetId: null,
    getInputs: () => { inputResolutions++; return { imageNodes: [], pendingSources: [], resolved: { ports: {} } }; },
    groupImages: () => [],
  };
  const initial = render({ ...options });
  inputResolutions = 0;
  const timings = [];
  let last;
  for (let frame = 1; frame <= frames; frame++) {
    options.nodes = options.nodes.map((node, index) => index ? node : { ...node, position: { x: frame, y: frame }, dragging: true });
    const start = performance.now();
    last = render({ ...options });
    timings.push(performance.now() - start);
  }
  assert.equal(inputResolutions, 0, 'Dragging must not re-resolve upstream data');
  assert.equal(last[0].position.x, frames, 'Every measured frame must apply its new position');
  assert.equal(last[0].data, initial[0].data, 'Dragging must preserve image data identity');
  assert(last.slice(1).every((node, index) => node === initial[index + 1]), 'Unmoved render nodes must remain identical');
  const sorted = timings.toSorted((a, b) => a - b);
  return { nodes: nodeCount, perImageSourceChars: options.nodes[0].data.url.length, frames, inputResolutions, meanMs: timings.reduce((sum, value) => sum + value, 0) / frames, p95Ms: sorted[Math.floor(frames * .95)], maxMs: sorted.at(-1) };
}
// Warm compilation/JIT before recording the two payload sizes.
sample(2, false);
const measurements = [sample(2, false), sample(2, true), sample(300, true)];
const report = { recordedAt: new Date().toISOString(), measurements, note: 'Production canvasRendering.ts executed in Node with two 16 MiB data URLs. CPU microbenchmark only; does not measure image decode, React commits, GPU painting or production FPS.' };
const output = path.join(root, 'build-cache', 'canvas-render-performance');
await fs.mkdir(output, { recursive: true });
await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
