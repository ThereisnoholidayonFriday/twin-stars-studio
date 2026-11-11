import { useState } from 'react';
import MessageMarkdown from './MessageMarkdown';

export default function ConversationReply({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 900;
  return <div className="conversation-reply">
    <div className={long && !expanded ? 'conversation-reply-folded' : undefined}><MessageMarkdown text={text}/></div>
    {long && <button className="conversation-reply-expand" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded ? '收起完整回复' : '展开完整回复'}</button>}
  </div>;
}
