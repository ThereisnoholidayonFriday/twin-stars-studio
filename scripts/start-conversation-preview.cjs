const path=require('node:path'),fs=require('node:fs/promises');
(async()=>{
  const {createServer}=await import('vite'),{default:react}=await import('@vitejs/plugin-react');
  const root=path.resolve(__dirname,'..'),out=path.join(root,'build-cache','conversation-preview');
  await fs.mkdir(out,{recursive:true});
  await fs.writeFile(path.join(out,'index.html'),'<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Twin Stars · 最新界面预览</title></head><body><div id="root"></div><script type="module" src="/scripts/conversation-preview.tsx"></script></body></html>');
  // No model, desktop or external proxy middleware in this annotation server.
  const server=await createServer({configFile:false,root,plugins:[react()],optimizeDeps:{entries:['scripts/conversation-preview.tsx']},server:{host:'127.0.0.1',port:5201,strictPort:true,watch:{ignored:['**/build-cache/**','**/release/**','**/resources/**']}}});
  await server.listen();
  const url=server.resolvedUrls.local[0]+'build-cache/conversation-preview/index.html?ui=ios&qa=conversation-20261111';
  await fs.writeFile(path.join(out,'server.json'),JSON.stringify({pid:process.pid,url,startedAt:new Date().toISOString(),apiEnabled:false},null,2));console.log(url);
})().catch(error=>{console.error(error);process.exit(1)});
