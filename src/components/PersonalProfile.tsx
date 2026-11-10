import { useState } from 'react';
import type { StudioState } from '../types';
export default function PersonalProfile({state,onChange}:{state:StudioState;onChange:(patch:Partial<StudioState>)=>void}) {
  const [draft,setDraft]=useState(state.personalProfile || {name:'设计师',bio:'',avatar:''});
  const [error,setError]=useState('');
  return <form className="personal-profile settings-panel" onSubmit={e=>{e.preventDefault();if(!draft.name.trim())return;onChange({personalProfile:{...draft,name:draft.name.trim(),bio:draft.bio.trim()}});setError('已保存个人资料');}}>
    <div className="profile-avatar-editor">{draft.avatar?<img src={draft.avatar} alt="个人头像"/>:<span>{draft.name.slice(0,1)||'我'}</span>}<label className="button secondary">上传头像<input hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传个人头像" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(file.size>5*1024*1024){setError('请选择 5 MB 以内的图片');return;}try{const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');canvas.width=canvas.height=192;const ctx=canvas.getContext('2d')!;const edge=Math.min(bitmap.width,bitmap.height);ctx.drawImage(bitmap,(bitmap.width-edge)/2,(bitmap.height-edge)/2,edge,edge,0,0,192,192);bitmap.close();setDraft(prev=>({...prev,avatar:canvas.toDataURL('image/png')}));setError('');}catch{setError('无法读取此图片，请选择 PNG、JPG 或 WebP');}}}/></label>{draft.avatar&&<button type="button" className="button secondary" onClick={()=>setDraft({...draft,avatar:''})}>移除头像</button>}</div>
    <label className="field">姓名<input required aria-label="个人姓名" maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label className="field">个人简介<textarea aria-label="个人简介" maxLength={400} value={draft.bio} onChange={e=>setDraft({...draft,bio:e.target.value})}/></label>
    <button className="button primary" type="submit" disabled={!draft.name.trim()}>保存个人资料</button>{error&&<p role="status">{error}</p>}
  </form>;
}
