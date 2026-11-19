import {it,expect,vi} from 'vitest';
import {createWorkspaceLifecycle,flushRendererWorkspace} from '../desktop/workspace-lifecycle.cjs';
it('flushes before service shutdown and permits only the final quit event',async()=>{
 const order=[];const guard=createWorkspaceLifecycle({flush:async()=>order.push('flush'),shutdown:async()=>order.push('shutdown'),quit:()=>order.push('quit'),reload:()=>{},onFailure:async()=>{}});
 const event={preventDefault:vi.fn()};await guard.beforeQuit(event);expect(order).toEqual(['flush','shutdown','quit']);expect(event.preventDefault).toHaveBeenCalledTimes(1);guard.beforeQuit(event);expect(event.preventDefault).toHaveBeenCalledTimes(1);
});
it('keeps the app usable on save failure and can retry',async()=>{
 const flush=vi.fn().mockRejectedValueOnce(Error('disk full')).mockResolvedValue(undefined),quit=vi.fn(),shutdown=vi.fn(),unlock=vi.fn(),onFailure=vi.fn();
 const guard=createWorkspaceLifecycle({flush,shutdown,quit,reload:vi.fn(),unlock,onFailure});
 expect(await guard.beforeQuit({preventDefault(){}})).toBe(false);expect(shutdown).not.toHaveBeenCalled();expect(quit).not.toHaveBeenCalled();expect(unlock).toHaveBeenCalled();expect(onFailure).toHaveBeenCalled();
 expect(await guard.beforeQuit({preventDefault(){}})).toBe(true);expect(quit).toHaveBeenCalledTimes(1);
});
it('coalesces duplicate requests and reloads only after flush acknowledgement',async()=>{
 let resolve;const flush=vi.fn(()=>new Promise(r=>resolve=r)),reload=vi.fn();const guard=createWorkspaceLifecycle({flush,reload,shutdown:vi.fn(),quit:vi.fn(),onFailure:vi.fn()});
 const a=guard.reload(),b=guard.reload();expect(flush).toHaveBeenCalledTimes(1);expect(reload).not.toHaveBeenCalled();resolve();await Promise.all([a,b]);expect(reload).toHaveBeenCalledTimes(1);
});
it('times out a hung renderer without reporting a successful flush',async()=>{
 const window={isDestroyed:()=>false,webContents:{executeJavaScript:()=>new Promise(()=>{})}};
 await expect(flushRendererWorkspace(window,20)).rejects.toThrow('超时');
});
it('rejects a destroyed renderer instead of claiming unsaved changes were preserved',async()=>{
 await expect(flushRendererWorkspace({isDestroyed:()=>true},20)).rejects.toThrow();
});
