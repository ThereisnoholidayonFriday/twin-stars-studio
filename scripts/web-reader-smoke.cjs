const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {createWebReader}=require('../desktop/web-reader.cjs');
const output=path.resolve(__dirname,'../build-cache/web-reader-smoke');
app.setPath('userData',path.join(output,'profile'));app.disableHardwareAcceleration();
const timer=setTimeout(()=>{console.error('Smoke timeout');app.exit(1)},90000);
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 await fs.mkdir(output,{recursive:true});
 const fixtureSession={fromPartition(id,options){const s=session.fromPartition(id,options);s.protocol.handle('https',request=>new Response(request.url.includes('bing.com')?'<html><title>搜索</title><body><ol><li class="b_algo"><h2><a href="https://example.com/product">产品来源</a></h2><div class="b_caption">真实搜索摘要</div></li></ol></body></html>':'<html><title>产品页面</title><body style="background:#eef4ff;color:#123;padding:60px;font:24px sans-serif"><h1>产品资料 RZ-810</h1><p>颜色：深蓝，尺寸：120cm。</p><a href="https://example.com/detail">详情</a><div style="height:1000px"></div><h2>页面底部</h2></body></html>',{headers:{'content-type':'text/html; charset=utf-8'}}));return s;}};
 const reader=createWebReader({BrowserWindow,session:fixtureSession});
 const read=await reader.tool('read-fixture',{tool:'read_webpage',url:'https://example.com/product'});
 assert.equal(read.ok,true);assert.match(read.text,/RZ-810/);assert.equal(read.title,'产品页面');assert.equal(read.links[0].title,'详情');
 const image=await reader.tool('view-fixture',{tool:'view_webpage',url:'https://example.com/product'});
 assert.match(image.image,/^data:image\/jpeg;base64,/);await fs.writeFile(path.join(output,'webpage.jpg'),Buffer.from(image.image.split(',')[1],'base64'));
 const search=await reader.tool('search-fixture',{tool:'search_web',query:'产品资料'});
 assert.equal(search.results[0].title,'产品来源');
 await assert.rejects(reader.tool('private',{tool:'read_webpage',url:'http://127.0.0.1'}));
 const real=createWebReader({BrowserWindow,session});
 const results={ok:true,fixture:{read:true,screenshot:true,search:true,privateAddressBlocked:true}};
 if(process.argv.includes('--live')){
   for(const [id,input] of [['live-page',{tool:'read_webpage',url:'https://example.com'}],['live-search',{tool:'search_web',query:'Electron BrowserWindow documentation'}]]){
     try{const r=await real.tool(id,input);results[id]={ok:r.ok,title:r.title,results:r.results?.length,text:r.text?.slice(0,300)};}catch(e){results[id]={ok:false,error:e.message};}
   }
 }
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));clearTimeout(timer);app.exit(0);
}).catch(error=>{console.error(error);clearTimeout(timer);app.exit(1)});

