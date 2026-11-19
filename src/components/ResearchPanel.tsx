import { mergeUploadImages } from '../scopedUpload';
import { isActiveItem } from "../lifecycle";
import { useRef } from "react";
import { ArrowRight, Plus, X } from "lucide-react";
import type { WorkbenchProps } from "../types";
import LocalFiles from "./LocalFiles";
import { importImage, uid, now } from "../utils";
export default function ResearchPanel({
  project,
  onChange,
  onNotify,
  onContinue,
}: Pick<WorkbenchProps, "project" | "onChange" | "onNotify"> & {
  onContinue: () => void;
}) {
  const latest = useRef(project);
  latest.current = project;
  const links = project.competitorLinks ?? [];
  const referenceLinks = project.referenceLinks ?? [""];
  const valid = (value: string) => {
    try {
      return ["http:", "https:"].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  };
  return (
    <section className="ds-panel">
      <header className="ds-heading">
        <h2>研究与参考</h2>
      </header>
      <p className="ds-subtle">
        竞品链接与参考资料均为选填，可直接继续。后续流程仍会按项目要求开展必要研究。
      </p>
      <div className="ds-research-card">
        <header>
          <h3>竞品店铺（选填）</h3>
          <button
            className="button secondary"
            onClick={() => onChange({ competitorLinks: [...links, ""] })}
          >
            <Plus size={13} />
            添加链接
          </button>
        </header>
        {links.map((url, i) => (
          <div className="ds-link" key={i}>
            <input
              aria-label={`竞品店铺链接 ${i + 1}`}
              type="url"
              placeholder="https://店铺地址"
              value={url}
              onChange={(e) =>
                onChange({
                  competitorLinks: links.map((s, j) =>
                    j === i ? e.target.value : s,
                  ),
                })
              }
            />
            {valid(url) && (
              <a href={url} target="_blank" rel="noreferrer">
                查看
              </a>
            )}
            <button
              className="icon-button"
              aria-label={`移除竞品链接 ${i + 1}`}
              onClick={() =>
                onChange({ competitorLinks: links.filter((_, j) => i !== j) })
              }
            >
              <X size={14} />
            </button>
          </div>
        ))}
        <button
          className="button secondary"
          disabled={!links.some(valid)}
          onClick={() => {
            const text = `请分析竞品店铺的配色、字体、排版和图片风格：\n${links.filter(valid).join("\n")}`;
            onChange({
              messages: [
                ...project.messages,
                { id: uid("message"), role: "user", text, time: now() },
                {
                  id: uid("message"),
                  role: "assistant",
                  text: "研究需求已记录。请上传店铺页面截图或文字资料后，在对话中提交分析要求。",
                  time: now(),
                },
              ],
            });
            onNotify("已把竞品研究需求加入项目对话；未执行联网分析。");
          }}
        >
          加入研究对话
        </button>
      </div>
      <LocalFiles
        documents={project.researchDocuments ?? []}
        sourcePath={project.researchPath}
        scopeKey={`${project.id}:research`}
        title="参考图与资料（选填）"
        description="添加参考网页、上传参考图，或选择本机参考文件夹。"
        compact
        onPathChange={(researchPath) => onChange({ researchPath })}
        onDocumentsChange={(researchDocuments) =>
          onChange({ researchDocuments })
        }
        onNotify={onNotify}
        onImported={async (documents, files) => {
          const targetId = project.id; const images = [];
          for (let index=0; index<files.length; index++) { const file=files[index],doc=documents[index]; if(!file.type.startsWith('image/')||!doc)continue; try{images.push({...await importImage(file),id:doc.id+':original-image'});}catch(e){onNotify((e as Error).message);}}
          const p=latest.current; const merged=mergeUploadImages(p,targetId,p.researchDocuments||[],documents,images);
          onChange({assets:merged.assets,researchAssetIds:[...new Set([...(p.researchAssetIds||[]),...merged.addedIds])]});
        }}
      >
        <div className="ds-reference-links">
          <header>
            <span>参考网页链接（选填）</span>
            <button
              className="button secondary"
              onClick={() =>
                onChange({ referenceLinks: [...referenceLinks, ""] })
              }
            >
              <Plus size={13} />
              添加参考链接
            </button>
          </header>
          {referenceLinks.map((url, index) => (
            <div className="ds-link" key={index}>
              <input
                type="url"
                aria-label={`参考网页链接 ${index + 1}`}
                placeholder="https://参考页面或图片地址"
                maxLength={4096}
                value={url}
                aria-invalid={!!url && !valid(url)}
                onChange={(event) =>
                  onChange({
                    referenceLinks: referenceLinks.map((value, i) =>
                      i === index ? event.target.value : value,
                    ),
                  })
                }
              />
              {valid(url) && (
                <a href={url.trim()} target="_blank" rel="noreferrer">
                  查看
                </a>
              )}
              <button
                className="icon-button"
                aria-label={`移除参考链接 ${index + 1}`}
                onClick={() =>
                  onChange({
                    referenceLinks: referenceLinks.filter(
                      (_, i) => i !== index,
                    ),
                  })
                }
              >
                <X size={14} />
              </button>
            </div>
          ))}
          <button
            className="button secondary"
            aria-label="将参考网页加入研究对话"
            disabled={!referenceLinks.some(valid)}
            onClick={() => {
              const text = `请参考以下网页或图片，分析配色、构图、字体和排版：\n${referenceLinks
                .filter(valid)
                .map((link) => link.trim())
                .join("\n")}`;
              onChange({
                messages: [
                  ...latest.current.messages,
                  { id: uid("message"), role: "user", text, time: now() },
                  {
                    id: uid("message"),
                    role: "assistant",
                    text: "参考链接已加入研究需求。链接保存在项目中；请上传页面内容以进行分析。",
                    time: now(),
                  },
                ],
              });
              onNotify("参考网页已加入项目对话；尚未读取网页内容。");
            }}
          >
            加入研究对话
          </button>
        </div>
      </LocalFiles>
      <div className="ds-reference-grid">
        {project.assets
          .filter(isActiveItem)
          .filter((a) => project.researchAssetIds?.includes(a.id))
          .map((asset) => (
            <figure key={asset.id}>
              <img src={asset.url} alt={asset.name} />
              <figcaption>{asset.name}</figcaption>
            </figure>
          ))}
      </div>
      <div className="wb-bottom-action">
        <span>填写内容随项目自动保存，也可以稍后补充。</span>
        <button type="button" className="button primary" onClick={onContinue}>
          继续到视觉方向
          <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}
