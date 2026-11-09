import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { makeProject } from "../data";
import type { Project } from "../types";
import ResearchPanel from "./ResearchPanel";

function render(project: Project) {
  return renderToStaticMarkup(
    <ResearchPanel project={project} onChange={vi.fn()} onNotify={vi.fn()} onContinue={vi.fn()} />,
  );
}

it("offers an enabled next step with no manual research materials", () => {
  const html = render(makeProject("无需手工研究资料"));
  expect(html).toContain("竞品链接与参考资料均为选填，可直接继续");
  expect(html).toContain("后续流程仍会按项目要求开展必要研究");
  const nextButton = html.match(/<button[^>]*>继续到视觉方向[\s\S]*?<\/button>/)?.[0];
  expect(nextButton).toBeDefined();
  expect(nextButton).not.toContain("disabled");
  expect(html).not.toMatch(/<input[^>]*required/);
});

it("keeps supplied links and research documents visible while allowing continuation", () => {
  const project = makeProject("已有参考资料");
  project.competitorLinks = ["https://example.com/competitor"];
  project.referenceLinks = ["https://example.com/reference"];
  project.researchDocuments = [{ id: "research", name: "参考说明.txt", type: "text/plain", size: 6, status: "parsed", content: "保留原文" }];
  const before = structuredClone(project);
  const html = render(project);
  expect(html).toContain('value="https://example.com/competitor"');
  expect(html).toContain('value="https://example.com/reference"');
  expect(html).toContain("参考说明.txt");
  expect(html).toMatch(/<button type="button" class="button primary">继续到视觉方向/);
  expect(project).toEqual(before);
});
