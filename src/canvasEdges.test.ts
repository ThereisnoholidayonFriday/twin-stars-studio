import { expect, it } from 'vitest';
import { visibleCanvasEdges } from './canvasEdges';
import type { Project } from './types';
it('connects new and legacy generated results to the visible upstream output', () => {
  const nodes: Project['nodes'] = [{ id: 'task', position: {x:0,y:0}, data: {kind:'generate',operation:'generate',label:'生成'} }, {id:'image',position:{x:600,y:0},data:{kind:'result',label:'结果'}}];
  const edge = {id:'e',source:'task',target:'image'};
  expect(visibleCanvasEdges(nodes,[edge])[0]).toEqual({...edge,sourceHandle:'out:image'});
  expect(edge).not.toHaveProperty('sourceHandle');
  expect(visibleCanvasEdges(nodes,[{...edge,sourceHandle:'out:image',targetHandle:'in:source'}])[0].targetHandle).toBe('in:source');
});
