import { expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget, ModuleKind } from 'typescript';
import { requestWorkbenchModel } from './workbenchModel';
import { projectDocumentContext } from './projectDocumentContext';
import { makeProject } from './data';
import { runAgentTask } from './agentTasks';
vi.mock('./agentTasks', async importOriginal => ({...await importOriginal<typeof import('./agentTasks')>(), runAgentTask: vi.fn(async()=>({ok:true,images:['data:image/png;base64,test'],elapsedMs:1}))}));
// Execute the actual dispatch segment, not a parallel copy of its routing logic.
const source = readFileSync('src/components/Workbench.tsx', 'utf8');
const segment = source.slice(source.indexOf('        let imagePromptCompiled = false;'), source.indexOf('        if (result.delivery !== "complete")'));
const js = transpileModule(segment + '\nreturn result;', { compilerOptions: { target: ScriptTarget.ES2022, module: ModuleKind.None } }).outputText;
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
const selected = { id: 'chosen', name: 'spec.txt', content: 'CURRENT_ONLY_EVIDENCE_937', status: 'parsed' as const, type: 'text/plain', size: 25 };
const model = { id: 'image-model', name: 'test', provider: 'test', baseUrl: 'http://127.0.0.1:18765/v1', modelId: 'qa-image', capabilities: ['image', 'edit'], category: 'image' as const, status: 'unverified' as const, concurrency: 1 };
async function run(binding: string | undefined, bridge: boolean, prepared = { delivery: 'complete', awaitingInput: false, text: 'COMPILED_EVIDENCE' }) {
 vi.mocked(runAgentTask).mockClear();
 const active = { ...makeProject('current'), documents: [selected], ...(binding ? { skillBinding: { id: binding, version: '1' } } : {}) };
 expect(projectDocumentContext(active, 'draw', [selected]).documents).toEqual([]);
 vi.stubGlobal('window', bridge ? { studioDesktop: { services: {} } } : {});
 const fetcher = vi.fn(async () => new Response(JSON.stringify({data:{ok:true,images:['data:image/png;base64,test'],elapsedMs:1}})));
 vi.stubGlobal('fetch', fetcher);
 const other = { ...makeProject('other'), id: 'other-project', documents: [{...selected,id:'other-doc',content:'OTHER_PROJECT_PRIVATE_482'}], memory: {version:1 as const,enabled:true,entries:[{id:'other-memory',text:'OTHER_PROJECT_PRIVATE_482',updatedAt:'2026-11-18T00:00:00Z'}]} };
 const dispatch = vi.fn(requestWorkbenchModel);
 const environment = { active, projectRef: {current:other}, invocation: {bindings: []}, action: 'image', taskPrompt: 'draw', models: [model], model, text: 'draw', references: [], requestDocuments: [selected], messages: [{role:'user',content:'draw'}], controller: new AbortController(), reportProgress: vi.fn(), studioCall: vi.fn(async()=>({analysisModelId:model.id})), supportsModelTask: ()=>true, requestPreparedChat: vi.fn(async()=>prepared), requestWorkbenchModel: dispatch, generationSettings: {enabled:true}, actor:{task:'generate'}, projectFolders: ()=>[], projectMemory: ()=>({enabled:false}), mountedRef:{current:false}, imageProgressKey:'test' };
 const call = new AsyncFunction(...Object.keys(environment), js);
 await call(...Object.values(environment));
 const body = bridge ? (vi.mocked(runAgentTask).mock.calls[0]?.[1] as {payload?:unknown})?.payload : fetcher.mock.calls.length ? JSON.parse((fetcher.mock.calls as unknown as [string,RequestInit][])[0][1].body as string) : undefined;
 return {dispatch,fetcher,body: body as {prompt:string}};
}
afterEach(()=>vi.unstubAllGlobals());
it.each([['twin-stars-agent-max',true],['other-skill',false],[undefined,false]] as const)('keeps explicit documents for uncompiled image dispatch %s / bridge %s',async(binding,bridge)=>{
 const {dispatch,body}=await run(binding,bridge);
 expect(dispatch.mock.calls[0][5]).toEqual([selected]);
 expect(body.prompt).toContain(selected.content);
 expect(body.prompt).not.toContain('OTHER_PROJECT_PRIVATE_482');
});
it('omits originals only after successful image_prompt compilation',async()=>{
 const {dispatch,body}=await run('other-skill',true);
 expect(dispatch.mock.calls[0][5]).toEqual([]);
 expect(body.prompt).toContain('COMPILED_EVIDENCE');
});
it.each([{delivery:'failed',awaitingInput:false,text:'preparation failed'},{delivery:'complete',awaitingInput:true,text:'need input'}])('does not generate after unsuccessful preparation %j',async prepared=>{
 await expect(run('other-skill',true,prepared)).rejects.toThrow(prepared.text);
 expect(vi.mocked(fetch)).not.toHaveBeenCalled();
 expect(runAgentTask).not.toHaveBeenCalled();
});
it('reads folder memory from the request snapshot while retaining same-project write guards',()=>{
 expect(source).toContain('? active.folderMemories?.[model.id]');
 expect(source).toContain('? Object.values(active.folderMemories || {})');
 expect(source).toContain('mountedRef.current && projectRef.current.id === active.id');
});
