import { expect, it, vi } from 'vitest';
import { commitWorkspaceChange } from './workspaceCommit';
it('applies registration before requesting durable acknowledgement',async()=>{
 const target=new EventTarget();const steps:string[]=[];
 target.addEventListener('studio:flush-workspace',event=>{steps.push('save');expect(steps).toEqual(['register','save']);(event as CustomEvent).detail.resolve();});
 await commitWorkspaceChange(()=>steps.push('register'),target);expect(steps).toEqual(['register','save']);
});
it('rejects failed durable save and does not mistake UI registration for persistence',async()=>{
 const target=new EventTarget();target.addEventListener('studio:flush-workspace',event=>(event as CustomEvent).detail.reject(new Error('disk full')));
 await expect(commitWorkspaceChange(()=>{},target)).rejects.toThrow('disk full');
});
it('fails closed if the workspace owner never acknowledges',async()=>{
 vi.useFakeTimers();try{const result=commitWorkspaceChange(()=>{},new EventTarget(),25);const failure=expect(result).rejects.toThrow('尚未确认');await vi.advanceTimersByTimeAsync(25);await failure;}finally{vi.useRealTimers();}
});
