import { beforeEach,expect,it,vi } from 'vitest';
const h=vi.hoisted(()=>({slots:[] as any[],i:0}));
vi.mock('react',async original=>({...await original<any>(),useState:(v:any)=>{const i=h.i++;h.slots[i]??={v};return[h.slots[i].v,(v:any)=>h.slots[i].v=v];},useRef:(v:any)=>{const i=h.i++;return h.slots[i]??={current:v};}}));
import RunRecovery from './RunRecovery';
let run:any,perform:any;
function render(patch={}){run={...run,...patch};h.i=0;return RunRecovery({run,busy:false,perform});}
function nodes(t:any,p:(n:any)=>boolean):any[]{if(!t||typeof t!=='object')return [];if(Array.isArray(t))return t.flatMap(n=>nodes(n,p));return [...(p(t)?[t]:[]),...nodes(t.props?.children,p)];}
function checkbox(t:any){return nodes(t,n=>n.type==='input'&&n.props.type==='checkbox')[0];}
function submit(t:any){return nodes(t,n=>n.type==='button'&&String(n.props.children).includes('确认后重试'))[0];}
beforeEach(()=>{h.slots=[];h.i=0;run={id:'R',failure:{kind:'model_unknown',requestId:'A',message:'unknown'}};perform=vi.fn().mockResolvedValue(false);});
it('request replacement and project replacement cannot reuse prior confirmation',()=>{checkbox(render()).props.onChange({target:{checked:true}});expect(submit(render()).props.disabled).toBeFalsy();let tree=render({failure:{...run.failure,requestId:'B'}});expect(checkbox(tree).props.checked).toBe(false);expect(submit(tree).props.disabled).toBe(true);checkbox(tree).props.onChange({target:{checked:true}});tree=render({id:'OTHER'});expect(checkbox(tree).props.checked).toBe(false);});
it('a failed retry requires a fresh confirmation and sends the exact request once',async()=>{checkbox(render()).props.onChange({target:{checked:true}});await submit(render()).props.onClick();expect(perform).toHaveBeenCalledExactlyOnceWith('runs.control',{action:'retry-text-request',value:{requestId:'A',confirmed:true}});expect(checkbox(render()).props.checked).toBe(false);expect(submit(render()).props.disabled).toBe(true);});
it('duplicate handler invocations cannot resend while pending',async()=>{let done!:(v:boolean)=>void;perform.mockImplementation(()=>new Promise(r=>done=r));checkbox(render()).props.onChange({target:{checked:true}});const button=submit(render());const one=button.props.onClick();await button.props.onClick();expect(perform).toHaveBeenCalledTimes(1);done(true);await one;});
