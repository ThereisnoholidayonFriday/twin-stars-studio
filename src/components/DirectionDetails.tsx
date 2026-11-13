import './DirectionDetails.css';

export default function DirectionDetails({ direction }: { direction: any }) {
  const style = direction.style_rules || {};
  const selected = direction.candidates?.find((c:any)=>c.concept_id === direction.selected_concept_id);
  const fields = [['构图',direction.visual_organization],['摄影与表现',direction.photography_or_expression],['色调',style.color],['光线与材质',[style.lighting,style.materials].filter(Boolean).join(' · ')],['文字层级',style.typography || direction.typography],['套图节奏',direction.set_rhythm]];
  return <div className="direction-description"><p className="direction-concept">{direction.core_concept}</p><dl>{fields.map(([label,value],index)=>typeof value === 'string' && value ? <div key={label} style={{gridRow:index+1}}><dt>{label}</dt><dd>{value}</dd></div> : null)}</dl>
    {!!direction.protected_items?.length && <p className="direction-protections">保持：{direction.protected_items.join('、')}</p>}
    {(selected?.decision_reason || direction.design_controls) && <details><summary>设计依据与控制</summary>{selected?.decision_reason && <p>{selected.decision_reason}</p>}{direction.design_controls?.design_read && <p>{direction.design_controls.design_read}</p>}{Object.entries(direction.design_controls?.dials || {}).map(([key,row]:[string,any])=><p key={key}>{{composition_variance:'构图变化',visual_energy:'视觉张力',information_density:'信息密度'}[key] || key}：{row.value} · {row.observable_target}</p>)}</details>}
  </div>;
}
