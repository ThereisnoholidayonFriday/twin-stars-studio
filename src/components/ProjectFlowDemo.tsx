import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Download, Pause, Play, RotateCcw } from 'lucide-react';
import type { Project } from '../types';
import { advanceDemo, demoLayoutPresets, demoDirections, demoSteps, selectedDemoDirections, reviseDemo, demoSampleVersion, defaultDemoStyle, demoOptions, confirmDemoOptions, demoSampleLimit, extendDemoSample, type DemoVisualStyle, type DemoAction, type ProjectFlowDemoState } from '../projectFlowDemo';
import { demoArtworkScope, demoSampleScope, demoRequirements } from '../demoArtwork';
import { DemoArchiveDownload, DemoImageDialog, DemoImageDownload, DemoImageView, useDemoImages } from './DemoArtworkGallery';
import ProjectRevisionEditor from './ProjectRevisionEditor';
import ProjectOptionsQuestions from './ProjectOptionsQuestions';
import DirectionDetails from './DirectionDetails';
import './ProjectFlowDemo.css';

function Reply({ title, children }: { title: string; children: ReactNode }) {
  return <article className="project-agent-message demo-reply"><header><span className="project-agent-mark">✦</span><strong>项目主导</strong><small>流程演示</small></header><h3>{title}</h3>{children}</article>;
}
export default function ProjectFlowDemo({ project, onChange }: { project: Project; onChange: (patch: Partial<Project>) => void }) {
  const state = project.workflowDemo!;
  const latest = useRef(state); latest.current = state;
  const change = useRef(onChange); change.current = onChange;
  const [revisionTarget, setRevisionTarget] = useState<{kind:'direction'|'sample';direction:string;version:number}>();
  const [style, setStyle] = useState<DemoVisualStyle>(defaultDemoStyle);
  const canRevise = !state.paused && [3,5,8].includes(state.step);
  const openRevision = (kind:'direction'|'sample', direction:string) => { setStyle(state.visualStyles?.[direction] || defaultDemoStyle); setRevisionTarget({kind,direction,version:state.revision}); };
  const [optionError,setOptionError]=useState('');
  const [sourceSelected,setSourceSelected]=useState<string[]>([]);
  const [preview, setPreview] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  const bottom = useRef<HTMLDivElement>(null);
  const act = (action: DemoAction, expected = state.revision, direction?: string | string[]) => {
    const next = advanceDemo(latest.current, action, expected, direction);
    if (next === latest.current) return;
    latest.current = next; change.current({ workflowDemo: next });
  };
  useEffect(() => {
    if (state.paused || ![0, 2, 4, 6, 7].includes(state.step)) return;
    const timer = setTimeout(() => act('tick', state.revision), 1500);
    return () => clearTimeout(timer);
  }, [state.step, state.revision, state.paused]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [state.step]);
  const updateOptions = (patch: Partial<ProjectFlowDemoState>) => { const next = { ...latest.current, ...patch, revision: latest.current.revision + 1 }; latest.current = next; change.current({ workflowDemo: next }); };
  const limit = { S: 4, A: 3, B: 2, C: 2 }[state.grade];
  const threshold = { S: 98, A: 85, B: 75, C: 75 }[state.grade];
  const selected = selectedDemoDirections(state);
  const chosen = demoDirections.filter(d => selected.includes(d.id));
  const requirements=demoRequirements(project);
  const finals=demoArtworkScope(project,state.step>=5?['D1','D2','D3']:[]);
  const samples=state.step>=5?demoSampleScope(project):[];
  const artwork=[...new Map([...samples,...finals].map(a=>[a.id,a])).values()];
  const { images, error: imageError, retry } = useDemoImages(artwork);
  const delivered = finals.filter(a => selected.includes(a.direction));
  const sourceRows=delivered.filter(a=>!state.sourceScope?.length || state.sourceScope.includes('*') || state.sourceScope.includes(a.id));
  const enlarged = artwork.find(a => a.id === preview);
  function download() {
    const text = `Twin Stars 完整流程演示\n仅为交互示例，未读取外部文件、联网、生图或执行真实终检。\n\n${demoSteps.join(' → ')}\n当前：${demoSteps[state.step]}\n等级：${state.grade}，每逻辑资产 ${limit} 次\n方向：${chosen.map(d => d.name).join('、') || '尚未选择'}\n共 ${delivered.length} 张示意图；每方向：主视觉 1200×1200；材质细节、生活场景各 1200×1600\n判断标准：${threshold} 分；产品、文字、物理、尺寸硬错误直接不合格。\n源文件：${state.source ? '另行确认当前图片与后处理预算' : '关闭'}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'Twin-Stars-流程演示说明.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="project-demo-conversation" aria-label="完整流程演示">
    <div className="demo-disclosure"><div><strong>完整流程演示</strong><p>示例资料与版式，用于体验确认和自动推进。不会调用模型或产生费用。</p></div>{state.step !== 8 && <button className="button secondary" onClick={() => act(state.paused ? 'resume' : 'pause')}>{state.paused ? <Play size={14}/> : <Pause size={14}/>} {state.paused ? '继续演示' : '暂停演示'}</button>}{state.step>1 && <button className="button secondary" onClick={()=>{setPicked([]);setSourceSelected([]);act('restart');}}>重新演示完整问答</button>}</div>
    <Reply title={state.step === 0 ? '正在读取示例资料…' : '资料已整理，制作范围清楚了'}>
      <p>产品图用于锁定奶白色面料、椅背拉扣、扶手与椅脚结构；空间参考只影响光线、构图和氛围。</p>
      {state.step > 0 && <><p>示例图需为 3 张：主视觉 1200 × 1200，细节与生活场景各 1200 × 1600。文案逐字保留，不添加未提供的材质或认证。</p><details><summary>查看示例资料与解析结论</summary><ul><li>产品图：chair.jpg · 产品身份参考</li><li>图需文档：LOOM 春季上新 · 示例图需.txt · 3 项要求</li><li>场景参考：interior.jpg · 用作视觉参考，不替代产品</li></ul><p>这里展示预设解析结果；真实项目会列出实际覆盖率、来源与未完成项。</p></details></>}
    </Reply>
    {state.step >= 1 && <Reply title={state.step === 1 ? '先确认制作选项，每批不超过三个问题' : '制作选项已确认（演示）'}>
      {state.step===1 ? <><ProjectOptionsQuestions demo draft={demoOptions(state)} disabled={state.paused} gradeInfo={{document_grades:[],document_grade_gap:'missing'}} imageModel="默认图像模型" onChange={optionDraft=>updateOptions({optionDraft})} onSubmit={()=>{try{const next=confirmDemoOptions(latest.current,latest.current.revision);latest.current=next;change.current({workflowDemo:next});setOptionError('');}catch(cause){setOptionError((cause as Error).message);}}}/>{optionError&&<p role="alert">{optionError}</p>}</> : <><p>{state.grade} 级 · {state.route==='lovart'?'Lovart · Nano Banana 2.1 / 2K':'软件模型 API · 默认图像模型'} · {state.sampleMode==='integrated_set'?'每方向一张整套集成预览':'每方向一张代表图'} · {state.mobile?'移动端：'+state.mobilePurpose+' '+state.mobileSize:'不增加移动端'} · {state.source?(state.sourceFormats?.join(' / ').toUpperCase() || 'PSD')+'，范围：'+(state.sourceScope?.join('、') || '全部选定成品'):'不导出源文件'}。</p><p>每逻辑资产最多 {limit} 次；公开研究词：{demoOptions(state).publicQuery}。这些选项已明确确认，未变化时不重复询问。</p></>}
    </Reply>}
    {state.step >= 2 && <Reply title="视觉方案与样图">
      <div className="project-direction-board" aria-label="视觉方案与样图">
        <p>{state.step===2?'正在演示定向研究与策划…':state.step===3?'请确认三方向大纲、逐图文案与预算；确认后制作样图。':state.step===4?'正在更新受影响样图，完成后在原方向卡片中展示…':'方案和样图一起对比，可以选一个、两个或全部三个方向，也可以先修改。'}</p>
        <details><summary>研究、资料依据与推荐</summary><p>示例观察：空间参考使用浅色墙面、柔和自然光和低对比材质。策划采用安静的摄影与清晰文案层级；推荐 D1 突出产品、D2 强调使用氛围、D3 展示结构细节。</p><p>这些是演示资料观察与策划建议，没有真实联网证据。正式任务会显示抓取来源、观察和推断；Agent 建议不会代替用户确认。</p><p>产品图锁定身份；场景参考影响氛围。产品结构、指定文案与尺寸属于固定要求。</p></details>
        {state.step===5 && <div className="demo-actions"><button className="button secondary" aria-pressed={picked.length===3} disabled={state.paused} onClick={()=>setPicked(['D1','D2','D3'])}>三个方向都选</button><button className="button secondary" disabled={state.paused||!picked.length} onClick={()=>setPicked([])}>清空选择</button></div>}
        {state.step>=3 && <div className="demo-samples direction-board">{demoDirections.map(d=>{const art=samples.find(a=>a.direction===d.id);const selectedNow=(state.step===5?picked:selected).includes(d.id);const ceiling=demoSampleLimit(state,d.id);return <article key={d.id} className={selectedNow?'is-selected':''}>
          <div className="direction-info"><h4>{d.id} · {d.name}</h4><DirectionDetails direction={{core_concept:d.concept,visual_organization:d.expression,photography_or_expression:d.id==='D1'?'自然光静物摄影':d.id==='D2'?'生活场景与局部画面并置':'面料特写与结构档案',style_rules:{color:d.id==='D1'?'浅灰与奶白':d.id==='D2'?'浅色空间与深绿信息区':'奶白产品与深蓝索引',lighting:'侧向柔光，保留面料层次',materials:'真实织物纹理',typography:'主标题优先，编号与说明次级'},set_rhythm:d.id==='D1'?'产品全貌 → 材质细节 → 使用场景':d.id==='D2'?'空间氛围 → 近景质感 → 使用关系':'形体 → 面料 → 场景索引',protected_items:['椅背拉扣','扶手与椅脚结构','原文文案'],design_controls:{design_read:'把舒适表达为可观察的空间、光线与材质关系',dials:{composition_variance:{value:d.id==='D1'?3:6,observable_target:d.expression},visual_energy:{value:3,observable_target:'安静的色彩与光线'},information_density:{value:d.id==='D3'?6:3,observable_target:'标题、索引与产品有明确层级'}}}}}/>
          {state.directionNotes?.[d.id]&&<p className="demo-revision-note">修订要求：{state.directionNotes[d.id]}</p>}
          </div><div className="direction-media">{art?<DemoImageView art={art} image={images.get(art.id)} onOpen={()=>setPreview(art.id)}/>:<div className="direction-preview-pending">{state.step===4?'样图更新中…':'确认方案后，在这里展示样图'}</div>}
          </div><div className="direction-controls"><div className="demo-actions"><button className="button secondary" aria-label={'修改方向 '+d.id} disabled={!canRevise} onClick={()=>openRevision('direction',d.id)}>修改方向</button>{art&&<button className="button secondary" aria-label={'修改样图 '+d.id} disabled={!canRevise||demoSampleVersion(state,d.id)>=ceiling} onClick={()=>openRevision('sample',d.id)}>修改样图</button>}</div>
          {art&&<><small>样图 v{demoSampleVersion(state,d.id)} · 示例次数 {demoSampleVersion(state,d.id)} / {ceiling}</small><small>{art.width} × {art.height} · {art.modules?'集成预览，不作为独立成品':'代表图，合格后复用'}</small><DemoImageDownload art={art} image={images.get(art.id)}/>{state.step===5?<label className="demo-direction-choice"><input type="checkbox" disabled={state.paused} checked={picked.includes(d.id)} onChange={e=>setPicked(ids=>e.target.checked?[...ids,d.id].sort():ids.filter(id=>id!==d.id))}/>选择 {d.id}</label>:<small>{selectedNow?'已选方向（演示）':'保留对比'}</small>}
          {state.step===5&&demoSampleVersion(state,d.id)>=ceiling&&<details><summary>当前样图次数已用完</summary><p>保留已有图片与次数。仅给 {d.id} 样图追加一次；此为无费用演示，真实任务需确认实际资产及额度。</p><button className="button secondary" disabled={state.paused} onClick={()=>{const next=extendDemoSample(latest.current,state.revision,d.id);latest.current=next;change.current({workflowDemo:next});}}>为 {d.id} 追加 1 次（演示）</button></details>}</>}
        </div></article>;})}</div>}
        {state.step>=3&&<details><summary>逐图计划、文案与预算</summary>{requirements.map(r=><p key={r.id}><strong>{r.title} · {r.size}</strong><br/>{r.copy}<br/>{r.description}<br/>角色：{r.id==='demo-mobile'?'移动端独立成品':'独立成品'} · 产品参考与场景参考分开</p>)}<p>每方向 {requirements.length} 张独立成品，每逻辑资产基础上限 {limit} 次，包含失败、样图和返修。{state.sampleMode==='integrated_set'?'另有每方向一张独立计账的集成预览；总览不替代任何独立成品。':'每方向合格代表图可复用为对应成品。'}</p></details>}
        {state.step===3?<button className="button primary" disabled={state.paused||!!revisionTarget} onClick={()=>act('outline')}>{state.revisions?.length?'确认修订方案，更新受影响样图':'认可方案，制作三张样图'}</button>:state.step>=4&&<p className="demo-confirmed"><Check size={14}/>当前方案、准确文案与范围已确认（演示）</p>}
        {state.step===5&&<><p role="status">已选 {picked.length} 个方向 · 共 {picked.length*requirements.length} 张独立成品；每张基础上限 {limit} 次。</p><button className="button primary" disabled={state.paused||!!revisionTarget||!picked.length||picked.some(d=>!images.has(samples.find(a=>a.direction===d)!.id))} onClick={()=>act('direction',state.revision,picked)}>确认 {picked.length} 个方向并制作整套</button></>}
        {state.step>=6&&<button className="button secondary" disabled={state.paused} onClick={()=>{setPicked(selected);setSourceSelected([]);act('reselect');}}>重新选择方向</button>}
        {imageError&&<p role="alert">{imageError}<button className="button secondary" onClick={retry}>重试图片</button></p>}
      </div>
    </Reply>}
    {state.step >= 6 && <Reply title={state.step === 6 ? '正在按选定方向延展整套（演示）' : delivered.length + ' 张图片已进入终检演示'}><p>已选：{chosen.map(d => d.name).join('、')}。{state.sampleMode==='integrated_set'?'集成预览仅用于风格确认；所有独立成品分别制作。':'每方向复用合格主视觉样图，再连续制作其他独立成品。'}产品参考、原文文案与尺寸要求贯穿全部图片。</p>{state.step >= 7 && <details><summary>查看 {delivered.length} 张制作记录</summary><ul>{delivered.map(a => <li key={a.id}>{a.direction} · {a.title} · {a.width} × {a.height} · 示例次数 {a.index === 1 ? 2 : 1} / {limit}{a.index === 1 ? '（含一次文字返修）' : ''}</li>)}</ul></details>}</Reply>}
    {state.step >= 7 && <Reply title={state.step === 7 ? '独立终检与预算内返修（演示）' : '终检示例：硬错误先修复，再重新检查'}><p>按 {state.grade} 级 ≥ {threshold} 分检查；产品结构、文字、物理或尺寸硬错误直接不合格。示例中细节图文字有误，返修一次后再审。</p><details><summary>检查过程示例</summary><p>独立评审接收实际图片、原始要求与已批准标准，审核绑定当前版本及图片哈希。</p><p>此演示没有生成图片或执行真实审核，因此不写入审核通过记录，也不创建图片哈希。</p></details></Reply>}
    {state.step===9&&<Reply title="源文件：确认当前图片版本与后处理范围"><p>已选择 {state.sourceFormats?.join(' / ').toUpperCase()}。逐图确认当前示意版本；实际任务需要查看真实成图，并单独授权后处理预算。</p><div className="demo-delivery-grid">{sourceRows.map(art=><article key={art.id}><DemoImageView art={art} image={images.get(art.id)} onOpen={()=>setPreview(art.id)}/><label><input type="checkbox" checked={sourceSelected.includes(art.id)} onChange={e=>setSourceSelected(ids=>e.target.checked?[...ids,art.id]:ids.filter(id=>id!==art.id))}/>接受 {art.direction} {art.title} v{art.version}</label></article>)}</div><p>本次演示后处理预算：0 次额外付费调用，仅演示已备素材的本地组装确认。真实任务缺少图层素材或 Photoshop 验证时保持待办，不能以平面图冒充源文件。</p>{!sourceRows.length&&<p role="alert">填写的源文件资产范围没有匹配当前成品，请重新演示并修改范围。</p>}<button className="button primary" disabled={state.paused||!sourceRows.length||sourceRows.some(a=>!images.has(a.id)||!sourceSelected.includes(a.id))} onClick={()=>act('source')}>确认这些当前版本与 0 次后处理预算（演示）</button></Reply>}
    {state.step === 8 && <Reply title="整套流程已演示完成"><p>{chosen.length} 个方向 · 共 {delivered.length} 张示意图，全部展开在下方。可放大、单张下载或打包下载。</p><p>下载内容为示例照片与排版，没有执行真实生图或终检。{state.source ? '已演示逐图与后处理预算确认；未创建 PSD/PSB，真实源文件仍需 Photoshop 验证。' : '本次未选择源文件。'}</p>
      <div className="demo-actions"><DemoArchiveDownload rows={delivered} images={images}/><button className="button secondary" onClick={download}><Download size={15}/>下载演示说明</button></div>
      {chosen.map(d => <section className="demo-delivery-group" key={d.id} aria-label={d.id + ' 交付示意图'}><h4>{d.id} · {d.name}<small>{requirements.length} 张</small></h4><div className="demo-delivery-grid">{delivered.filter(a => a.direction === d.id).map(art => <article key={art.id}><DemoImageView art={art} image={images.get(art.id)} onOpen={() => setPreview(art.id)}/><strong>{art.title}</strong><small>{art.width} × {art.height} · PNG 示意图</small><DemoImageDownload art={art} image={images.get(art.id)}/></article>)}</div></section>)}
      <div className="demo-actions"><button className="button secondary" onClick={() => { setPicked([]); setSourceSelected([]); act('restart'); }}><RotateCcw size={15}/>重新演示</button></div>
    </Reply>}
    {state.step !== 8 && <p className="demo-live-status" role="status">{state.paused ? '演示已暂停' : demoSteps[state.step]}</p>}
    {!!state.revisions?.length && <details className="demo-revision-history"><summary>修订记录 · {state.revisions.length} 条</summary>{state.revisions.map(r => <p key={r.revision}><strong>{r.direction} · {r.kind === 'direction' ? '修改方向' : '修改样图'}</strong><br/>{r.request}</p>)}</details>}
    <div ref={bottom}/>
    {revisionTarget && <ProjectRevisionEditor title={(revisionTarget.kind === 'direction' ? '修改方向 ' : '修改样图 ') + revisionTarget.direction} description={revisionTarget.kind === 'direction' ? '修改后先确认新版方案，再更新受影响样图。演示按下方版式生成示意，文字要求会保留在记录中；真实项目由 Agent 解读执行。' : '只更新这个方向的样图，保留其他样图和已用次数。演示按下方版式预设更新示意；真实项目由 Agent 结合当前图片执行修改。'} submitLabel={revisionTarget.kind === 'direction' ? '提交方向修改' : '提交样图修改'} disabled={!canRevise} onClose={() => setRevisionTarget(undefined)} onSubmit={request => {
      const next = reviseDemo(latest.current,revisionTarget.version,revisionTarget.kind,revisionTarget.direction,request,style);
      latest.current=next; change.current({workflowDemo:next}); setPicked([]); return true;
    }}><div className="demo-revision-options"><label>演示版式<select aria-label="演示版式" value={style.layout} onChange={e => setStyle({...style,layout:e.target.value as DemoVisualStyle['layout']})}>{demoLayoutPresets.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></label></div></ProjectRevisionEditor>}
    {enlarged && images.has(enlarged.id) && <DemoImageDialog art={enlarged} image={images.get(enlarged.id)!} onClose={() => setPreview(undefined)}/>}
  </div>;
}
