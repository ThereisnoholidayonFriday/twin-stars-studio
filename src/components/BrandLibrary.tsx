import {
  BookOpen,
  CaseSensitive,
  Grid2X2,
  Palette,
  Shapes,
} from "lucide-react";
import type { Project } from "../types";
import LocalFiles from "./LocalFiles";
import "./BrandLibrary.css";

export type BrandLibraryProps = {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onNotify: (message: string) => void;
};
export default function BrandLibrary({
  project,
  onChange,
  onNotify,
}: BrandLibraryProps) {
  const guidance = project.brandGuidance || {
    fonts: "",
    layout: "",
    icons: "",
    colors: "",
  };
  return (
    <div className="bl-page">
      <header className="bl-heading">
        <span>BRAND LIBRARY</span>
        <h1>品牌规范</h1>
        <p>上传品牌手册，再补充设计执行时需要遵守的规则。</p>
      </header>
      <div className="bl-summary">
        <BookOpen size={21} />
        <div>
          <strong>{project.name}</strong>
          <span>
            文档与说明保存到当前项目，转换为另一种项目时会复制一份规范。
          </span>
        </div>
      </div>
      <div className="bl-basics">
        <label>
          品牌名称
          <input
            value={project.brand}
            onChange={(event) => onChange({ brand: event.target.value })}
            placeholder="填写品牌名称"
          />
        </label>
        <label>
          主要图内语种
          <select
            value={project.language}
            onChange={(event) => onChange({ language: event.target.value })}
          >
            {[
              ...new Set([
                project.language,
                "简体中文",
                "繁体中文",
                "English",
                "日本語",
                "한국어",
              ]),
            ]
              .filter(Boolean)
              .map((language) => (
                <option key={language}>{language}</option>
              ))}
          </select>
        </label>
      </div>
      <LocalFiles
        key={project.id}
        documents={project.brandDocuments || []}
        scopeKey={`${project.id}:brand`}
        onDocumentsChange={(brandDocuments) => onChange({ brandDocuments })}
        onNotify={onNotify}
        title="品牌文档与素材"
        description="上传品牌手册、字体说明、标志或参考稿。原文件保存在本机，尚未自动提取设计规则。"
      />
      <div className="bl-section-heading">
        <h2>设计规则说明</h2>
        <p>已有手册可填写页码与重点；没有规定的项目可留空。</p>
      </div>
      <div className="bl-guidance-grid">
        {[
          {
            key: "fonts" as const,
            title: "字体与文字",
            icon: CaseSensitive,
            hint: "字体名称、字重、标题与正文字号、行距、替代字体…",
          },
          {
            key: "layout" as const,
            title: "排版与留白",
            icon: Grid2X2,
            hint: "图文比例、对齐方式、边距、版式参考、移动端阅读要求…",
          },
          {
            key: "icons" as const,
            title: "图标与标志",
            icon: Shapes,
            hint: "Logo安全距离、最小尺寸、图标线宽、允许与禁止的用法…",
          },
          {
            key: "colors" as const,
            title: "色彩与背景",
            icon: Palette,
            hint: "主色与辅助色（可写HEX值）、背景色、明暗比例、禁用色…",
          },
        ].map(({ key, title, icon: Icon, hint }) => (
          <label className="bl-guidance" key={key}>
            <span>
              <Icon size={17} />
              {title}
            </span>
            <textarea
              value={guidance[key]}
              onChange={(event) =>
                onChange({
                  brandGuidance: { ...guidance, [key]: event.target.value },
                })
              }
              placeholder={hint}
            />
          </label>
        ))}
      </div>
      <label className="bl-additional">
        <span>其他品牌说明与产品保护要求</span>
        <textarea
          value={project.brandRules}
          onChange={(event) => onChange({ brandRules: event.target.value })}
          placeholder="补充产品结构、材质、品牌标识、图内措辞、不可修改项等要求…"
        />
      </label>
      <p className="bl-note">
        这些说明会保存到项目。真实模型尚未接入，系统不会声称已自动应用或验证品牌规则。
      </p>
    </div>
  );
}
