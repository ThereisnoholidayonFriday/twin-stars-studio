import { Download } from "lucide-react";
import type { BrandRule, BrandRuleSection } from "../brandProvenance";
import { downloadLocalFile } from "../localLibrary";

export default function BrandRuleSources({ rules, section, onNotify }: {
  rules: BrandRule[];
  section?: BrandRuleSection;
  onNotify: (message: string) => void;
}) {
  const items = rules.filter(rule => !section || rule.section === section);
  return <div className="bl-rule-list">
    {items.length ? items.map(rule => <article className="bl-rule" key={rule.id}>
      <span className={`bl-origin bl-origin-${rule.origin}`}>
        {rule.origin === "document" ? "文档明确要求" : "AI 解释"}
      </span>
      <p>{rule.text}</p>
      <details>
        <summary>原文出处 · {rule.sources.length} 处</summary>
        {rule.sources.map((source, index) => <div className="bl-rule-source" key={`${source.sourceId}:${index}`}>
          <strong>{source.documentName}</strong>
          <span>{source.locator}</span>
          <small>本次读取的固定文件版本{source.storageKey ? ` · ${source.storageKey.slice(-8)}` : " · 已保存文字"}</small>
          {source.quote ? <blockquote>{source.quote}</blockquote> : <p>基于已读取{source.kind === "image" ? "图片" : "文字"}的解释，不作为文档逐字要求。</p>}
          {source.storageKey && <button type="button" className="button" onClick={() => {
            void downloadLocalFile(source.storageKey!, source.documentName).catch(error =>
              onNotify(error instanceof Error ? error.message : "原文件下载失败"),
            );
          }}><Download size={13} />下载该版本原文件</button>}
        </div>)}
      </details>
    </article>) : <p className="bl-note">文档未说明，待补充。</p>}
  </div>;
}
