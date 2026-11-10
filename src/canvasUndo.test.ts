import { expect, it, vi } from 'vitest';
import { retainedCanvasUndo } from './canvasUndo';
import type { Project } from './types';

it('retains image undo steps without serializing their original pixels', () => {
  const url = 'data:image/jpeg;base64,' + 'x'.repeat(4 * 1024 * 1024);
  const undo = Array.from({length:30}, (_,x)=>({nodes:[{id:'image',position:{x,y:0},data:{kind:'image' as const,label:'图',url}}],edges:[]}));
  const stringify = vi.spyOn(JSON, 'stringify').mockImplementation(() => { throw Error('Must not serialize pixels'); });
  let result: ReturnType<typeof retainedCanvasUndo>;
  try { result = retainedCanvasUndo({undo,redo:[]}); } finally { stringify.mockRestore(); }
  expect(result!.undo).toHaveLength(30);
  expect(result!.undo[0]).toBe(undo[0]);
  expect(result!.undo.at(-1)?.nodes[0].data.url).toBe(url);
});
it('bounds large metadata histories, keeps newest steps, and does not mutate inputs', () => {
  const snapshot = (id:string) => ({nodes:Array.from({length:1800}, (_,x)=>({id:id+x,position:{x,y:0},data:{kind:'prompt' as const,label:'x'.repeat(400)}})),edges:[]});
  const history = {undo:[snapshot('old'),snapshot('new')],redo:[]} satisfies Project['canvasUndo'];
  const result = retainedCanvasUndo(history);
  expect(result.undo.length).toBeLessThan(2);
  if (result.undo.length) expect(result.undo.at(-1)).toBe(history.undo.at(-1));
  expect(history.undo).toHaveLength(2);
});
