const crypto=require('node:crypto');
async function flushRendererWorkspace(window, timeoutMs=15000) {
  if(!window || window.isDestroyed() || window.webContents.isDestroyed?.()) throw Error('窗口不可用，无法确认最后编辑已保存');
  const nonce=crypto.randomUUID();let timer;
  const script=`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve:()=>resolve(${JSON.stringify(nonce)}),reject:error=>reject(new Error(error?.message||String(error)))}})))`;
  try {
    const acknowledged=await Promise.race([window.webContents.executeJavaScript(script),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('等待项目保存确认超时；未退出或重载')),timeoutMs);})]);
    if(acknowledged!==nonce)throw Error('保存确认不匹配；未退出或重载');
  } finally {clearTimeout(timer);}
}
function createWorkspaceLifecycle({flush,shutdown,quit,reload,onFailure=()=>{},lock=()=>{},unlock=()=>{}}) {
  let approved=false,pending,pendingAction;
  function request(action) {
    if(approved)return Promise.resolve(true);
    if(pending)return pendingAction===action?pending:pending.then(ok=>ok?request(action):false);
    pendingAction=action;
    const task=(async()=>{
      let success=false;
      try {lock();await flush();if(action==='quit'){await shutdown();approved=true;quit();}else await reload();success=true;return true;}
      catch(error){try{await onFailure(error,action);}catch{}return false;}
      finally {if(!success||action!=='quit')unlock();}
    })();
    pending=task.finally(()=>{pending=undefined;pendingAction=undefined;});return pending;
  }
  return {beforeQuit(event){if(approved)return;event.preventDefault();return request('quit');},reload:()=>request('reload')};
}
module.exports={flushRendererWorkspace,createWorkspaceLifecycle};
