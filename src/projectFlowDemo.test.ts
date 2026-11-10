import { describe, expect, it } from 'vitest';
import { advanceDemo, initialDemoState, makeFlowDemoProject, selectedDemoDirections, reviseDemo, defaultDemoStyle } from './projectFlowDemo';
import { demoArtworkArchive, demoArtworkScope } from './demoArtwork';
import { unzipSync } from 'fflate';

describe('isolated conversation demo', () => {
  it('invalidates changed decisions, preserves sibling samples and charges only the revised sample', () => {
    const original = { ...initialDemoState(), step: 5, directions: ['D1', 'D2'] };
    let state = reviseDemo(original, 0, 'direction', 'D1', '留白更多', {layout:'airy',tone:'warm'});
    expect(state).toMatchObject({step:3,directions:[],sampleVersions:{D1:1,D2:1,D3:1}});
    expect(advanceDemo(state,'direction',state.revision,['D1'])).toBe(state);
    state = advanceDemo(state,'outline',state.revision); state = advanceDemo(state,'tick',state.revision);
    expect(state.sampleVersions).toEqual({D1:2,D2:1,D3:1});
    const before = state;
    state = reviseDemo(state,state.revision,'sample','D2','改暖色',{layout:'original',tone:'warm'});
    expect(state.step).toBe(4);
    state = advanceDemo(state,'tick',state.revision);
    expect(state.sampleVersions).toEqual({D1:2,D2:2,D3:1});
    expect(state.directionNotes).toEqual({D1:'留白更多'});
    const project = makeFlowDemoProject();
    const oldRows = demoArtworkScope({...project,workflowDemo:before},['D1','D2','D3']);
    const newRows = demoArtworkScope({...project,workflowDemo:state},['D1','D2','D3']);
    expect(newRows.filter(a=>a.direction!=='D2')).toEqual(oldRows.filter(a=>a.direction!=='D2'));
    expect(JSON.parse(JSON.stringify(state)).revisions).toHaveLength(2);
  });
  it('rejects stale, paused, empty and exhausted revisions without resetting budgets', () => {
    const state = {...initialDemoState(),step:5,sampleVersions:{D1:3,D2:1,D3:1}};
    expect(()=>reviseDemo(state,0,'sample','D1','改图',defaultDemoStyle)).toThrow('次数已用完');
    expect(()=>reviseDemo(state,1,'sample','D2','改图',defaultDemoStyle)).toThrow('版本');
    expect(()=>reviseDemo({...state,paused:true},0,'sample','D2','改图',defaultDemoStyle)).toThrow('阶段');
    expect(()=>reviseDemo(state,0,'direction','D2',' ',defaultDemoStyle)).toThrow('阶段');
  });
  it('supports two or all directions, restores legacy single choice and rejects invalid scope', () => {
    const state = { ...initialDemoState(), step: 5 };
    for (const invalid of [[], ['D1', 'D1'], ['D1', 'D4']]) expect(advanceDemo(state, 'direction', 0, invalid)).toBe(state);
    expect(selectedDemoDirections({ ...state, direction: 'D2' })).toEqual(['D2']);
    const next = advanceDemo(state, 'direction', 0, ['D3','D1','D2']);
    expect(selectedDemoDirections(JSON.parse(JSON.stringify(next)))).toEqual(['D1','D2','D3']);
    expect(next.direction).toBeUndefined();
    expect(advanceDemo(next, 'direction', 0, ['D1'])).toBe(next);
    const project = makeFlowDemoProject();
    expect(demoArtworkScope(project, selectedDemoDirections(next))).toHaveLength(9);
    expect(demoArtworkScope(project, ['D1','D3'])).toHaveLength(6);
    expect(demoArtworkScope(project, ['D2']).map(a => [a.width,a.height])).toEqual([[1200,1200],[1200,1600],[1200,1600]]);
  });
  it('archives exactly the displayed selection and refuses incomplete image downloads', async () => {
    const rows = demoArtworkScope(makeFlowDemoProject(), ['D1','D3']);
    const images = new Map(rows.map(row => [row.id, new Blob([row.id], { type: 'image/png' })]));
    const zip = unzipSync(new Uint8Array(await (await demoArtworkArchive(rows, images)).arrayBuffer()));
    expect(Object.keys(zip)).toHaveLength(7);
    expect(Object.keys(zip).filter(n => n.endsWith('.png'))).toHaveLength(6);
    expect(Object.keys(zip).some(n => n.startsWith('D2'))).toBe(false);
    images.delete(rows[0].id);
    await expect(demoArtworkArchive(rows, images)).rejects.toThrow('尚未准备完成');
  });
  it('automatically advances only ordinary stages and waits for all three decisions', () => {
    let state = initialDemoState();
    state = advanceDemo(state, 'tick', state.revision);
    expect(state.step).toBe(1);
    expect(advanceDemo(state, 'tick', state.revision)).toBe(state);
    state = advanceDemo(state, 'options', state.revision);
    state = advanceDemo(state, 'tick', state.revision);
    expect(state.step).toBe(3);
    expect(advanceDemo(state, 'direction', state.revision, 'D2')).toBe(state);
    state = advanceDemo(state, 'outline', state.revision);
    state = advanceDemo(state, 'tick', state.revision);
    expect(state.step).toBe(5);
    expect(advanceDemo(state, 'tick', state.revision)).toBe(state);
    expect(advanceDemo(state, 'direction', state.revision, 'missing')).toBe(state);
    state = advanceDemo(state, 'direction', state.revision, 'D2');
    state = advanceDemo(state, 'tick', state.revision);
    state = advanceDemo(state, 'tick', state.revision);
    expect(state).toMatchObject({ step: 8, direction: 'D2' });
  });
  it('rejects stale double clicks and timers, preserving choices through pause and serialization', () => {
    const initial = initialDemoState();
    const paused = advanceDemo(initial, 'pause', initial.revision);
    expect(advanceDemo(paused, 'tick', initial.revision)).toBe(paused);
    expect(advanceDemo(paused, 'tick', paused.revision)).toBe(paused);
    const restored = JSON.parse(JSON.stringify(paused));
    const resumed = advanceDemo(restored, 'resume', restored.revision);
    const current = advanceDemo(resumed, 'tick', resumed.revision);
    const next = advanceDemo(current, 'options', current.revision);
    expect(advanceDemo(next, 'options', current.revision)).toBe(next);
    const restarted = advanceDemo(next, 'restart', next.revision);
    expect(restarted.step).toBe(0);
    expect(advanceDemo(restarted, 'tick', next.revision)).toBe(restarted);
  });
  it('creates a new demo without production approvals, attempts or generated assets', () => {
    const p = makeFlowDemoProject(), other = makeFlowDemoProject();
    expect(p.id).not.toBe(other.id);
    expect(p.skillRunId).toBeUndefined();
    expect(p.skillBinding).toBeUndefined();
    expect(p.optionsConfirmed || p.outlineConfirmed).toBe(false);
    expect(p.tasks).toEqual([]);
    expect(p.assets.every(a => a.origin === 'demo' && a.status === 'source')).toBe(true);
    expect(p.assets.map(a => a.materialRole)).toEqual(['product', 'reference']);
  });
});
