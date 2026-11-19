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

it('re-reads a saved original without replacing identity or creating duplicates', async () => {
 const {rereadLocalDocument}=await import('./localLibrary');
 const original={id:'old',name:'old.docx',storageKey:'saved-key',type:'application/octet-stream',size:3,status:'attached' as const};
 const result=await rereadLocalDocument(original,{read:async key=>{expect(key).toBe('saved-key');return new Blob(['abc']);},parse:async()=>({content:'saved evidence',reading:{state:'text-extracted',version:'hash',warnings:[]}})});
 expect(result).toMatchObject({id:'old',storageKey:'saved-key',name:'old.docx',status:'parsed',content:'saved evidence'});
 expect(original.status).toBe('attached');
});
it('reports missing or corrupt saved originals without losing identity or existing content',async()=>{
 const {rereadLocalDocument}=await import('./localLibrary');
 const original={id:'old',name:'old.docx',storageKey:'saved-key',type:'application/octet-stream',size:3,content:'previous extraction',status:'parsed' as const};
 const missing=await rereadLocalDocument(original,{read:async()=>null});
 expect(missing).toMatchObject({id:'old',storageKey:'saved-key',content:'previous extraction',status:'attached',reading:{state:'failed'}});
 const corrupt=await rereadLocalDocument(original,{read:async()=>new Blob(['bad']),parse:async()=>{throw Error('corrupt');}});
 expect(corrupt.reading?.warnings.join()).toContain('corrupt');expect(corrupt.content).toBe(original.content);
});
it('retains previous text when the parser returns a structured failure',async()=>{
 const {rereadLocalDocument}=await import('./localLibrary');
 const original={id:'old',name:'old.docx',storageKey:'saved-key',type:'',size:3,content:'previous extraction',status:'parsed' as const};
 const result=await rereadLocalDocument(original,{read:async()=>new Blob(['bad']),parse:async()=>({content:'',reading:{state:'failed',version:'bad-hash',warnings:['corrupt archive']}})});
 expect(result.content).toBe('previous extraction');expect(result.status).toBe('attached');expect(result.reading?.state).toBe('failed');
});
it('retains offline small text parsing without a desktop bridge while refusing Office pseudo-parsing',async()=>{
 const {rereadLocalDocument}=await import('./localLibrary');
 const base={id:'d',storageKey:'key',type:'text/plain',size:3,status:'attached' as const};
 const text=await rereadLocalDocument({...base,name:'spec.txt'},{read:async()=>new Blob(['offline facts'],{type:'text/plain'})});
 expect(text.status).toBe('parsed');expect(text.content).toBe('offline facts');expect(text.reading).toMatchObject({state:'text-extracted',version:'key'});
 const office=await rereadLocalDocument({...base,name:'spec.docx',type:'application/octet-stream'},{read:async()=>new Blob(['binary'],{type:'application/octet-stream'})});
 expect(office.status).toBe('attached');expect(office.reading?.state).toBe('failed');expect(office.content).toBeUndefined();
});
