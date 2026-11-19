import { afterEach, expect, it, vi } from 'vitest';
import { startMaxProject } from './studioServices';
import { makeProject } from './data';
afterEach(()=>vi.unstubAllGlobals());
it('preflight rejection prevents imports, task submission and model work',async()=>{const call=vi.fn(async(_action: string, _input?: unknown)=>({ok:false,error:'local preflight blocked'}));vi.stubGlobal('window',{studioDesktop:{services:{call}}});await expect(startMaxProject(makeProject('test'),[],'start',vi.fn())).rejects.toThrow('local preflight blocked');expect(call.mock.calls.map(c=>c[0])).toEqual(['workflow.preflight']);});
it('existing run is returned without restarting, importing or resetting budgets',async()=>{const run={id:'old',status:'blocked',analysisBudget:{used:{tokens:999}}};const call=vi.fn(async(_action: string, _input?: unknown)=>({ok:true,data:{existingRun:run}}));vi.stubGlobal('window',{studioDesktop:{services:{call}}});expect(await startMaxProject(makeProject('test'),[],'start',vi.fn())).toBe(run);expect(call.mock.calls.map(c=>c[0])).toEqual(['workflow.preflight']);});
