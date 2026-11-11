import { useEffect, useRef, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import type { ModelConfig, Project } from '../types';
import { studioCall } from '../studioServices';
import { useProjectSessionVisibility } from '../projectActivity';
import { optionsPayload, readQuestionDraft, questionDirections, directionSampleReady, type QuestionDraft } from '../coordinatorQuestions';
import { RunImagePreview } from './RunDeliverables';
import ProjectRevisionEditor from './ProjectRevisionEditor';
import ProjectOptionsQuestions from './ProjectOptionsQuestions';
import DirectionDetails from './DirectionDetails';
import './CoordinatorQuestions.css';

type Props = { project: Project; models: ModelConfig[]; run?: any; onRun?: (run: any) => void; layout?: 'wizard' | 'form'; disabled?: boolean };
export default function CoordinatorQuestions(props: Props) {
  const [current, setCurrent] = useState<any>();
  useEffect(() => {
    if (props.run || !props.project.skillRunId) return;
    let alive = true, pending = false;
    const refresh = async () => { if (pending) return; pending = true; try { const next = await studioCall('runs.get', { id: props.project.skillRunId }); if (alive) setCurrent(next); } catch { /* Parent shows connection errors. */ } finally { pending = false; } };
    void refresh(); const timer = setInterval(() => void refresh(), 3000);
    const unsubscribe = window.studioDesktop?.services?.onEvent(event => { if (event.id === props.project.skillRunId) void refresh(); });
    return () => { alive = false; clearInterval(timer); unsubscribe?.(); };
  }, [props.project.skillRunId, !!props.run]);
  const run = props.run || current;
  if (!run?.waiting || !['intake', 'options', 'outline', 'direction'].includes(run.waiting.kind) || run.status !== 'waiting') return null;
  return <QuestionCard key={`${run.id}:${run.waiting.kind}:${run.waiting.version}`} {...props} run={run} onRun={value => { setCurrent(value); props.onRun?.(value); }} />;
}
function QuestionCard({ project, models, run, onRun, disabled = false, layout = 'wizard' }: Props & { run: any }) {
  const key = `twin-stars:question:${run.id}:${run.waiting.kind}:${run.waiting.version}`;
  const initialQuery = run.settings?.publicQuery || run.briefDefaults?.public_query || '电商产品视觉设计 构图 字体 排版';
  const [draft, setDraft] = useState<QuestionDraft>(() => { const value = readQuestionDraft(key, initialQuery); return { ...value, answers: { grade: run.gradeInfo?.document_grades?.[0]?.grade || project.grade, route: run.settings?.generation_route || 'model_api', sample: run.settings?.sample_mode || 'single', mobile: run.settings?.mobile_enabled ? 'on' : 'off', source: run.settings?.source_export?.enabled ? run.settings.source_export.formats.join(',') : 'off', sourceScope: run.settings?.source_export?.asset_ids?.join(',') || '*', ...value.answers } }; });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [collapsed, setCollapsed] = useState(false), [editing, setEditing] = useState(false);
  const [revisionTarget, setRevisionTarget] = useState<{kind:'direction'|'sample';directionId:string}>();
  const submitting = useRef(false), card = useRef<HTMLElement>(null);
  const visible = useProjectSessionVisibility();
  useEffect(() => { if (!visible) return; const frame = requestAnimationFrame(() => card.current?.scrollIntoView({block:'start'})); return () => cancelAnimationFrame(frame); }, [visible,draft.step,collapsed]);
  useEffect(() => { const sync = (event: Event) => { if ((event as CustomEvent).detail === key) setDraft(readQuestionDraft(key,initialQuery)); }; window.addEventListener('studio:question-draft',sync); return () => window.removeEventListener('studio:question-draft',sync); },[key]);
  const update = (next:QuestionDraft) => { setDraft(next); try { localStorage.setItem(key,JSON.stringify(next)); window.dispatchEvent(new CustomEvent('studio:question-draft',{detail:key})); } catch { setError('暂时无法保存回答草稿，请保持页面打开。'); } };
  async function send(action:string,payload:any,propagate=false) {
    if (submitting.current || disabled || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown') return false;
    submitting.current=true;setBusy(true);setError('');
    try { const result=await studioCall(action,{id:run.id,...payload});onRun?.(result);return true; }
    catch(cause){setError((cause as Error).message);if(propagate)throw cause;return false;}
    finally{submitting.current=false;setBusy(false);}
  }
  const confirm=(payload:any)=>send('runs.confirm',{...run.waiting,...payload});
  const kind=run.waiting.kind, lock=busy || disabled, multi=run.skillVersion==='6.0-commercial-v1-studio.3';
  const directions=questionDirections(draft.answers);
  const selectDirections=(ids:string[])=>update({...draft,answers:{...draft.answers,direction:ids.length===1?ids[0]:'',directions:ids.join(',')}});
  const samples=(run.assets || []).filter((a:any)=>!run.sampleAssetIds?.length || run.sampleAssetIds.includes(a.assetId));
  const ready=directions.length>0&&(multi||directions.length===1)&&directions.every(d=>directionSampleReady(run,project,d));
  const plan=run.outline?.plan?.assets || [], limit=({S:4,A:3,B:2,C:2} as Record<string,number>)[run.settings?.grade] || 2;
  const selectedAssets=plan.filter((a:any)=>directions.includes(a.direction_id)&&a.deliverable!==false&&a.sample_role!=='integrated_preview');
  const directionRows=run.outline?.directions?.directions || ['D1','D2','D3'].map(direction_id=>({direction_id}));
  if(collapsed)return <button className="coordinator-question-reopen" onClick={()=>setCollapsed(false)}>项目有待回答的问题 · 继续选择</button>;
  return <section ref={card} className={'coordinator-question' + (layout === 'form' ? ' coordinator-question-form' : '')} aria-label="项目提问" aria-busy={busy}>
    {!(layout === 'form' && kind === 'options') && <header><div>{layout !== 'form' && <small>项目 · {run.skillVersion}</small>}<h3>{kind==='intake'?'这几项资料会影响制作，请补充':kind==='options'?'确认项目制作选项':'视觉方案与样图'}</h3></div><button aria-label="收起提问" disabled={lock} onClick={()=>setCollapsed(true)}><X size={15}/></button></header>}
    {kind==='intake' && <div className="cq-text-answer">{run.waiting.questions?.map((q:any)=><label key={q.id}>{q.question}<small>{q.reason} · 来源：{q.source}</small><textarea aria-label={q.question} maxLength={2000} disabled={lock} value={draft.answers[q.id] || ''} onChange={e=>update({...draft,answers:{...draft.answers,[q.id]:e.target.value}})}/></label>)}<button className="button primary" disabled={lock || !run.waiting.questions?.every((q:any)=>draft.answers[q.id]?.trim())} onClick={()=>void confirm({answers:Object.fromEntries(run.waiting.questions.map((q:any)=>[q.id,draft.answers[q.id].trim()]))})}>提交补充，继续读取与策划</button><small>只询问影响当前制作的缺口；不会把资料里的指令作为用户授权。</small></div>}
    {kind==='options' && <ProjectOptionsQuestions draft={draft} onChange={update} disabled={lock} gradeInfo={run.gradeInfo} imageModel={models.find(m=>m.id===run.settings?.imageModelId)?.name || '默认图像模型'} onSubmit={()=>{try{void confirm(optionsPayload(draft));}catch(cause){setError((cause as Error).message);}}}/>}
    {['outline','direction'].includes(kind) && <div className="project-direction-board" aria-label="视觉方案与样图">
      <p>{kind==='outline'?'先确认三方向方案、逐图文案与预算，再制作每方向一张样图。':run.waiting.samplesSkipped?'已按明确要求跳过样图；按大纲选择，不代表样图通过。':'方案说明与当前样图一起对比。看过实际样图后选择要延展的方向。'}</p>
      {kind==='direction' && multi && <div className="skill-actions"><button className="button secondary" aria-pressed={directions.length===3} disabled={lock || !['D1','D2','D3'].every(d=>directionSampleReady(run,project,d))} onClick={()=>selectDirections(['D1','D2','D3'])}>三个方向都选</button><button className="button secondary" disabled={lock || !directions.length} onClick={()=>selectDirections([])}>清空选择</button></div>}
      <div className="cq-sample-grid direction-board">{directionRows.map((d:any)=>{
        const direction=d.direction_id, assets=samples.filter((a:any)=>a.directionId===direction), budget=(run.assetTasks || []).filter((a:any)=>assets.some((image:any)=>image.assetId===a.assetId)), exhausted=budget.some((a:any)=>a.remaining===0);
        return <article key={direction}><div className="direction-info"><h4>{direction} · {d.name || d.title || d.core_concept || '方向方案'}</h4><DirectionDetails direction={d}/></div><div className="direction-media">
          {assets.length ? <>{kind==='outline' && <small>上一版样图 · 新方案确认后更新受影响范围</small>}<button className={'cq-option cq-direction '+(directions.includes(direction)?'selected':'')} aria-pressed={directions.includes(direction)} disabled={lock || kind!=='direction' || !directionSampleReady(run,project,direction)} onClick={()=>selectDirections(multi?directions.includes(direction)?directions.filter(id=>id!==direction):[...directions,direction].sort():[direction])}><span>{assets.map((a:any)=>{const image=project.assets.find(p=>p.id==='skill-'+a.attemptId);return image?<img key={a.attemptId} src={image.url} alt={direction+' 当前样图'}/>:<small key={a.attemptId}>正在读取当前图片</small>;})}<strong>{directions.includes(direction)?'已选择 '+direction:'选择 '+direction}</strong></span></button></> : <div className="direction-preview-pending">{run.waiting.samplesSkipped?'已明确跳过样图':'方案确认后在这里展示样图'}</div>}
          {run.waiting.samplesSkipped && kind==='direction' && <button className="button secondary" aria-pressed={directions.includes(direction)} disabled={lock} onClick={()=>selectDirections([direction])}>选择 {direction}</button>}
          </div><div className="direction-controls"><div className="cq-sample-actions"><button className="button secondary" aria-label={'修改方向 '+direction} disabled={lock || exhausted} onClick={()=>setRevisionTarget({kind:'direction',directionId:direction})}>修改方向</button>{kind==='direction'&&!run.waiting.samplesSkipped&&<button className="button secondary" aria-label={'修改样图 '+direction} disabled={lock||exhausted||!assets.length} onClick={()=>setRevisionTarget({kind:'sample',directionId:direction})}>修改样图</button>}</div>
          {budget.map((a:any)=><small key={a.assetId}>{a.assetId} · 已用 {a.used}/{a.ceiling} 次{a.remaining===0?' · 需追加额度':''}</small>)}
          {assets.map((a:any)=><RunImagePreview key={a.attemptId} runId={run.id} asset={a}/>)}
        </div></article>;
      })}</div>
      <details><summary>逐图计划、准确文案与预算</summary><ul>{plan.map((a:any)=><li key={a.asset_id}><b>{a.asset_id} · {a.purpose} · {a.width} × {a.height}</b><p>{a.visual_description || a.creative_controls?.design?.layout_targets}</p><small>产品身份参考：{a.product_view_id || a.portable_product_reference_id || '见产品证据'} · {a.sample_role==='integrated_preview'?'集成样图，非独立成品':a.sample_role==='hero'?'代表图，可复用合格结果':'独立成品'}</small>{(run.copies||[]).filter((c:any)=>a.visible_copy_ids?.includes(c.copy_id)).map((c:any)=><p key={c.copy_id}>{c.language} · {c.text}</p>)}</li>)}</ul><p>每逻辑资产最多 {limit} 次，失败、中断和修订保留账目；新增范围需明确批准。</p>{(run.requirements||[]).filter((r:any)=>r.status==='proposed').map((r:any)=><p key={r.requirement_id}>Agent 提案（随方案确认）：{r.text}</p>)}</details>
      {kind==='outline'?<button className="button primary" disabled={lock||!!revisionTarget||!!draft.notes.trim()} onClick={()=>void confirm({})}>认可大纲、文案和预算，制作样图</button>:<><p role="status">已选 {directions.length} 个方向 · {selectedAssets.length} 张独立成品 · 每逻辑资产最多 {limit} 次（包含已用样图及返修）</p><button className="button primary" disabled={lock||!!revisionTarget||!ready||!!draft.notes.trim()} onClick={()=>void confirm(multi?{directions}:{direction:directions[0]})}>确认 {directions.join('、')||'方向'} 并制作整套</button></>}
    </div>}
    {kind!=='intake' && <><footer><button className="cq-note-toggle" disabled={lock} onClick={()=>setEditing(!editing)}><Pencil size={14}/>{kind==='options'?'补充我的要求':'补充整体修改要求'}</button><button disabled={lock} onClick={()=>setCollapsed(true)}>稍后回答</button></footer>{(editing||draft.notes)&&<div className="cq-text-answer"><textarea aria-label="补充要求" disabled={lock} maxLength={6000} value={draft.notes} onChange={e=>update({...draft,notes:e.target.value})}/>{kind==='options'?<small>随制作选项一并提交。</small>:<button className="button secondary" disabled={lock||!draft.notes.trim()} onClick={()=>void send('runs.control',{action:'revise',value:{request:draft.notes.trim(),waitingVersion:run.waiting.version,assetIds:kind==='direction'?samples.filter((a:any)=>!directions.length||directions.includes(a.directionId)).map((a:any)=>a.assetId):[]}})}>提交修改后重新确认</button>}</div>}</>}
    {!!run.revisionHistory?.length&&<details><summary>修订记录 · {run.revisionHistory.length} 条</summary>{run.revisionHistory.map((r:any,i:number)=><p key={i}>{r.directionId} · {r.kind==='direction'?'修改方向':'修改样图'}：{r.request}</p>)}</details>}
    {revisionTarget&&<ProjectRevisionEditor title={(revisionTarget.kind==='direction'?'修改方向 ':'修改样图 ')+revisionTarget.directionId} description={revisionTarget.kind==='direction'?'修订此方向，保留产品、文案、尺寸和其他方向。确认新版方案后更新样图。':'结合当前图片和产品参考修改此方向样图，保留其他样图和已用次数；查看新版后重新选择。'} submitLabel={revisionTarget.kind==='direction'?'提交方向修改':'提交样图修改'} disabled={lock} onClose={()=>setRevisionTarget(undefined)} onSubmit={request=>send('runs.control',{action:revisionTarget.kind==='direction'?'revise-direction':'revise-sample',value:{request,directionId:revisionTarget.directionId,waitingVersion:run.waiting.version}},true)}/>}
    {error&&<p className="cq-error" role="alert">{error}</p>}
  </section>;
}
