import type { QuestionDraft } from '../coordinatorQuestions';
import { useEffect, useState } from 'react';
import { studioCall } from '../studioServices';
import './ProjectOptionsQuestions.css';

export default function ProjectOptionsQuestions({ draft, onChange, onSubmit, disabled, gradeInfo, imageModel = '默认图像模型', demo = false }: {
  draft: QuestionDraft; onChange: (value: QuestionDraft) => void; onSubmit: () => void; disabled?: boolean; gradeInfo?: any; imageModel?: string; demo?: boolean;
}) {
  const [lovartReady,setLovartReady]=useState(false);
  useEffect(()=>{let active=true;if(window.studioDesktop?.services)void studioCall('lovart.available').then(result=>{if(active)setLovartReady(result?.ready===true);}).catch(()=>{});return()=>{active=false;};},[]);
  const routeUnavailable=draft.answers.route==='lovart'&&!lovartReady;
  const second = draft.step >= 3;
  const answer = (key: string, value: string) => onChange({ ...draft, answers: { ...draft.answers, [key]: value } });
  const choice = (key: string, title: string, options: {value:string;title:string;detail:string}[]) => <fieldset><legend>{title}</legend>{options.map(option => <label key={option.value} className={draft.answers[key] === option.value ? 'selected' : ''}><input type="radio" name={'project-option-'+key} checked={draft.answers[key] === option.value} disabled={disabled} onChange={() => answer(key, option.value)}/><span><strong>{option.title}</strong><small>{option.detail}</small></span></label>)}</fieldset>;
  return <div className="project-options-questions cq-options-form">
    <p className="option-batch-label">制作选项 · 第 {second ? 2 : 1} / 2 组{demo ? '（演示）' : ''}</p>
    {!second ? <>
      <p className="document-grade-evidence">{gradeInfo?.document_grades?.length ? <>文档等级：{gradeInfo.document_grades.map((g:any) => `${g.grade} · ${g.path} ${g.locator}「${g.quote}」`).join('；')}。{new Set(gradeInfo.document_grades.map((g:any)=>g.grade)).size > 1 ? '资料有混合等级，请选择一个统一等级。' : '请确认采用文档等级或改为其他等级。'}</> : <>资料{gradeInfo?.document_grade_gap === 'unreadable' ? '中的等级无法识别' : '未提供可确定的等级'}，请确认本项目采用的等级。</>}</p>
      {choice('grade','1. 采用哪个项目等级？',['S','A','B','C'].map(g=>({value:g,title:`${g} 级`,detail:`成品评分 ≥ ${{S:98,A:85,B:75,C:75}[g]}；每逻辑资产最多 ${{S:4,A:3,B:2,C:2}[g]} 次，含样图、失败与修改。`})))}
      {choice('route','2. 使用哪个生图路径？',[{value:'model_api',title:`模型 API · ${imageModel}`,detail:'使用设置中的图像模型。'},...(lovartReady?[{value:'lovart',title:'Lovart · Nano Banana 2.1 / 2K',detail:'MCP 连接与生成工具检测已通过。'}]:[])])}
      {routeUnavailable&&<p role="alert">之前选择的 Lovart 连接目前不可用，请在设置中连接后重试，或明确改选模型 API。</p>}
      {choice('sample','3. 怎样比较三方向样图？',[{value:'single',title:'单张代表图',detail:'每个方向一张，共三张；采用同一核心任务、目标尺寸和准确文案。'},{value:'integrated_set',title:'整套集成预览',detail:'每方向一张总览，宽取图需第一张，高为各张原始高度之和；总览不能代替独立成品。'}])}
      <button className="button primary" disabled={disabled || routeUnavailable || !['grade','route','sample'].every(k=>draft.answers[k])} onClick={()=>onChange({...draft,step:3})}>确认这三项，继续其他选项</button>
    </> : <>
      <div className="option-confirmed-summary"><span>已选 {draft.answers.grade} 级 · {draft.answers.route === 'lovart' ? 'Lovart' : imageModel} · {draft.answers.sample === 'integrated_set' ? '整套集成预览' : '单张代表图'}</span><button className="button secondary" disabled={disabled} onClick={()=>onChange({...draft,step:0})}>修改前三项</button></div>
      {choice('mobile','4. 是否增加移动端范围？',[{value:'off',title:'不增加（默认）',detail:'按原图需制作，仍检查实际使用尺寸的可读性。'},{value:'on',title:'增加移动端范围',detail:'在方案中列出移动端用途、尺寸、文案和预算；尺寸缺失时先补齐。'}])}
      {draft.answers.mobile==='on' && <div className="field"><label>移动端用途<input aria-label="移动端用途" disabled={disabled} value={draft.answers.mobilePurpose || ''} onChange={e=>answer('mobilePurpose',e.target.value)} placeholder="例如：移动端主视觉"/></label><label>追加图片尺寸<input aria-label="移动端尺寸" disabled={disabled} value={draft.answers.mobileSize || ''} onChange={e=>answer('mobileSize',e.target.value)} placeholder="宽 × 高，例如 750 × 1000"/></label><small>每个选定方向新增一张此用途图片，单独计入资产与预算。</small></div>}
      {choice('source','5. 是否需要可编辑源文件？',[{value:'off',title:'只交付成图（默认）',detail:'交付合格图片、完整中文 Prompt、产品参考及版本记录。'},{value:'psd',title:'PSD',detail:'成图后逐图确认当前版本；源文件另有后处理预算和 Photoshop 验证。'},{value:'psb',title:'PSB',detail:'适合大型画布；需真实重开、改字及图层编辑验证。'},{value:'psd,psb',title:'PSD 与 PSB',detail:'两种格式分别验证；没有真实可编辑文件时保留未完成说明。'}])}
      {draft.answers.source !== 'off' && <label className="field">源文件图片范围<input aria-label="源文件图片范围" value={draft.answers.sourceScope || '*'} disabled={disabled} onChange={e=>answer('sourceScope',e.target.value)} placeholder="* 表示最终选定方向全部成品；或填写具体资产 ID"/><small>* 表示最终选定方向全部独立成品；也可用逗号分隔具体资产 ID。范围会纳入方案。</small></label>}
      <label className="field">6. 是否开展外部研究？<select aria-label="外部研究" value={draft.answers.research || 'on'} disabled={disabled} onChange={e=>answer('research',e.target.value)}><option value="on">开展外部研究</option><option value="off">不开展，仅使用已有资料</option></select></label>
      {draft.answers.research === 'off' ? <p>本次不进行外部研究，仅依据已有资料策划；不会标记为已调研，也不跳过产品事实、资料校验或终检。</p> : <><fieldset><legend>6. 使用这些公开关键词进行研究？</legend><p>Agent 已准备关键词，可以直接采用或修改。</p><input aria-label="公开搜索关键词" value={draft.publicQuery} maxLength={500} disabled={disabled} onChange={e=>onChange({...draft,publicQuery:e.target.value})}/><small>只外发这里显示的公开关键词，研究结果区分来源、观察与推断。</small></fieldset></>}
      {routeUnavailable&&<p role="alert">Lovart 尚未连接成功，请修改前三项或在设置中完成连接。</p>}
      <button className="button primary" disabled={disabled || routeUnavailable || draft.answers.research !== 'off' && !draft.publicQuery.trim() || !draft.answers.mobile || !draft.answers.source} onClick={onSubmit}>确认选项并继续</button>
    </>}
  </div>;
}
