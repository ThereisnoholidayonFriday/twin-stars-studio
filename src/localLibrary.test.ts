import { describe, expect, it } from "vitest";
import {
  collectDirectoryFiles,
  isReadableText,
  normalizeRelativePath,
  localFileLimit,
  importLocalDocuments,
  type LocalDirectoryHandle,
} from "./localLibrary";
const file = (name: string, content = "test") => ({
  kind: "file" as const,
  name,
  getFile: async () => new File([content], name),
});
const folder = (name: string, entries: unknown[]): LocalDirectoryHandle => ({
  kind: "directory",
  name,
  async *values() {
    for (const entry of entries)
      yield entry as Awaited<
        ReturnType<LocalDirectoryHandle["values"]>
      > extends AsyncIterable<infer T>
        ? T
        : never;
  },
});
describe("local directory intake", () => {
  it('rejects empty uploads before creating unreadable project attachments', async () => {
    const result = await importLocalDocuments([new File([], '00_原生PNG'), new File([], '空图需.xlsx')]);
    expect(result.files).toEqual([]); expect(result.documents).toEqual([]);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain('关联文件夹');
  });
  it('allows image-heavy Office files while retaining limits for other formats', async () => {
    const entry = (name: string, size: number) => ({ kind: 'file', name, getFile: async () => ({ name, size }) });
    const result = await collectDirectoryFiles(folder('资料', [entry('图需.xlsx', 87 * 1024 * 1024), entry('培训.pptx', 60 * 1024 * 1024), entry('过大.xlsx', localFileLimit('过大.xlsx') + 1), entry('普通.txt', 51 * 1024 * 1024)]));
    expect(result.files.map(({ file }) => file.name)).toEqual(['图需.xlsx', '培训.pptx']);
    expect(result.warnings.join()).toContain('过大.xlsx 超过 256 MB');
    expect(result.warnings.join()).toContain('普通.txt 超过 50 MB');
  });
  it("reads real file objects recursively with their relative paths", async () => {
    const result = await collectDirectoryFiles(
      folder("商品", [file("说明.txt"), folder("照片", [file("主图.png")])]),
    );
    expect(result.files.map((entry) => entry.relativePath)).toEqual([
      "商品/说明.txt",
      "商品/照片/主图.png",
    ]);
    expect(await result.files[0].file.text()).toBe("test");
    expect(result.warnings).toEqual([]);
  });
  it("limits a directory import without silently losing the reason", async () => {
    const result = await collectDirectoryFiles(
      folder("素材", [file("1.txt"), file("2.txt")]),
      { maxFiles: 1 },
    );
    expect(result.files).toHaveLength(1);
    expect(result.warnings.join()).toContain("最多读取 1");
    const bytes = await collectDirectoryFiles(
      folder("素材", [file("large.txt", "123456"), file("small.txt", "1")]),
      { maxBytes: 2 },
    );
    expect(bytes.files.map((entry) => entry.file.name)).toEqual(["small.txt"]);
    expect(bytes.warnings.join()).toContain("总容量");
  });
  it("reports inaccessible files and continues importing readable files", async () => {
    const result = await collectDirectoryFiles(
      folder("素材", [
        {
          kind: "file",
          name: "locked.pdf",
          getFile: async () => {
            throw Error("denied");
          },
        },
        file("readme.md"),
      ]),
    );
    expect(result.files).toHaveLength(1);
    expect(result.warnings.join()).toContain("locked.pdf");
  });
  it("never interprets a recorded path as filesystem permission or binary documents as parsed text", () => {
    expect(normalizeRelativePath("产品\\./参考/../图片.jpg")).toBe(
      "产品/参考/图片.jpg",
    );
    expect(isReadableText("品牌手册.pdf", "application/pdf")).toBe(false);
    expect(isReadableText("图需.md")).toBe(true);
  });
});
