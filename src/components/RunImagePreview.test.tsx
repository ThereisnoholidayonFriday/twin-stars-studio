import { beforeEach, afterEach, expect, it, vi } from 'vitest';

// Deterministic hook harness: executes the real component/event handlers and
// effect cleanup without a browser or a provider request.
const hooks = vi.hoisted(() => ({ slots: [] as any[], cursor: 0, pending: [] as (() => void)[], writes: 0 }));
const call = vi.hoisted(() => vi.fn());
vi.mock('../studioServices', () => ({ studioCall: call }));
vi.mock('react', async original => ({
  ...await original<any>(),
  useState: (initial: any) => {
    const i = hooks.cursor++;
    hooks.slots[i] ??= { value: initial };
    return [hooks.slots[i].value, (value: any) => { hooks.writes++; hooks.slots[i].value = typeof value === 'function' ? value(hooks.slots[i].value) : value; }];
  },
  useRef: (initial: any) => { const i = hooks.cursor++; return hooks.slots[i] ??= { current: initial }; },
  useEffect: effect,
  useLayoutEffect: effect,
}));
function effect(callback: () => any, deps: any[]) {
  const i = hooks.cursor++, prior = hooks.slots[i];
  if (!prior || deps.some((value, index) => !Object.is(value, prior.deps[index]))) {
    hooks.pending.push(() => { prior?.cleanup?.(); hooks.slots[i] = { deps, cleanup: callback() }; });
  }
}
import { RunImagePreview } from './RunDeliverables';
let props: any;
let listeners: Map<string, any>;
function render(patch = {}) {
  props = { ...props, ...patch }; hooks.cursor = 0;
  let tree = RunImagePreview(props);
  const pending = hooks.pending.splice(0); pending.forEach(fn => fn());
  if (pending.length) { hooks.cursor = 0; tree = RunImagePreview(props); hooks.pending.splice(0).forEach(fn => fn()); }
  return tree;
}
function nodes(tree: any, predicate: (node: any) => boolean): any[] {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, predicate));
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
function button(tree: any) { return nodes(tree, n => n.props?.className === 'run-preview-button')[0]; }
function image(tree: any) { return nodes(tree, n => n.type === 'img')[0]; }
function deferred() { let resolve!: (s: string) => void, reject!: (e: Error) => void; const promise = new Promise<string>((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; }
beforeEach(() => {
  hooks.slots = []; hooks.cursor = 0; hooks.pending = []; hooks.writes = 0; call.mockReset(); listeners = new Map();
  vi.stubGlobal('window', { addEventListener: (name: string, fn: any) => listeners.set(name, fn), removeEventListener: (name: string, fn: any) => { if (listeners.get(name) === fn) listeners.delete(name); } });
  props = { runId: 'R', asset: { assetId: 'A', attemptId: 'a1', width: 100, height: 100 } };
});
afterEach(() => { hooks.slots.forEach(slot => slot.cleanup?.()); vi.unstubAllGlobals(); });
it.each(['attemptId', 'assetId', 'runId'])('ignores old success and releases loading after %s changes', async field => {
  const old = deferred(), fresh = deferred(); call.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const first = button(render()).props.onClick();
  const patch = field === 'runId' ? { runId: 'R2' } : { asset: { ...props.asset, [field]: 'B' } };
  let tree = render(patch); expect(button(tree).props.disabled).toBe(false);
  const second = button(tree).props.onClick();
  old.resolve('old-image'); await first;
  tree = render(); expect(image(tree)).toBeUndefined(); expect(button(tree).props.disabled).toBe(true);
  fresh.resolve('new-image'); await second;
  expect(image(render()).props.src).toBe('new-image');
});
it('does not surface an obsolete failure or unlock the newer request', async () => {
  const old = deferred(), fresh = deferred(); call.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const first = button(render()).props.onClick();
  const second = button(render({ runId: 'R2' })).props.onClick();
  old.reject(new Error('obsolete')); await first;
  let tree = render(); expect(nodes(tree, n => n.props?.role === 'alert')).toHaveLength(0); expect(button(tree).props.disabled).toBe(true);
  fresh.reject(new Error('current-failure')); await second;
  tree = render(); expect(nodes(tree, n => n.props?.role === 'alert')[0].props.children).toBe('current-failure'); expect(button(tree).props.disabled).toBe(false);
  call.mockResolvedValueOnce('retry-image'); await button(tree).props.onClick(); expect(image(render()).props.src).toBe('retry-image');
});
it('Escape cancels a pending preview without reopening on late success and permits retry', async () => {
  const pending = deferred(); call.mockReturnValueOnce(pending.promise);
  const first = button(render()).props.onClick(); render();
  listeners.get('keydown')?.({ key: 'Escape' });
  pending.resolve('late'); await first;
  let tree = render(); expect(image(tree)).toBeUndefined(); expect(button(tree).props.disabled).toBe(false);
  call.mockResolvedValueOnce('retry'); await button(tree).props.onClick(); expect(image(render()).props.src).toBe('retry');
});
it.each(['resolve', 'reject'])('unmount invalidates pending %s without state writes', async outcome => {
  const pending = deferred(); call.mockReturnValueOnce(pending.promise);
  const first = button(render()).props.onClick(); render();
  hooks.slots.forEach(slot => slot.cleanup?.()); const writes = hooks.writes;
  if (outcome === 'resolve') pending.resolve('late'); else pending.reject(new Error('late'));
  await first; expect(hooks.writes).toBe(writes);
});
it('close button and backdrop dismiss the preview', async () => {
  call.mockResolvedValue('image'); await button(render()).props.onClick();
  let tree = render(); const dialog = nodes(tree, n => n.props?.role === 'dialog')[0];
  nodes(dialog, n => n.type === 'button').at(-1).props.onClick(); expect(image(render())).toBeUndefined();
  await button(render()).props.onClick(); tree = render(); nodes(tree, n => n.props?.role === 'dialog')[0].props.onClick(); expect(image(render())).toBeUndefined();
});
