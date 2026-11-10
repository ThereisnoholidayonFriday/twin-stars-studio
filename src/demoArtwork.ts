import { zip, strToU8 } from 'fflate';
import { defaultDemoStyle, demoDirections, demoSampleVersion, type DemoVisualStyle } from './projectFlowDemo';
import type { Project } from './types';

export type DemoArtwork = { id: string; direction: string; title: string; copy: string; width: number; height: number; index: number; style?: DemoVisualStyle; version?: number; modules?: DemoArtwork[] };
export function demoRequirements(project: Project) {
  const state=project.workflowDemo;
  return state?.mobile && state.mobileSize ? [...project.requirements,{...project.requirements[0],id:'demo-mobile',title:state.mobilePurpose || '移动端主视觉',size:state.mobileSize,description:'按当前确认的移动端用途、尺寸与准确文案制作独立成品。'}] : project.requirements;
}
export function demoSampleScope(project: Project): DemoArtwork[] {
  return demoDirections.map(d=>{const rows=demoArtworkScope(project,[d.id]);return project.workflowDemo?.sampleMode==='integrated_set'?{...rows[0],id:d.id+'-integrated-preview',title:'整套集成预览',index:-1,width:rows[0].width,height:rows.reduce((sum,row)=>sum+row.height,0),modules:rows}:rows[0];});
}
export function demoArtworkScope(project: Project, directions: string[]): DemoArtwork[] {
  return demoDirections.filter(d => directions.includes(d.id)).flatMap(d => demoRequirements(project).map((r, index) => {
    const size = r.size.match(/(\d+)\s*[×xX*]\s*(\d+)/);
    return { id: `${d.id}-${r.id}`, direction: d.id, title: r.title, copy: r.copy, width: Number(size?.[1] || 1200), height: Number(size?.[2] || 1600), index, style: project.workflowDemo?.visualStyles?.[d.id] || defaultDemoStyle, version: project.workflowDemo ? demoSampleVersion(project.workflowDemo, d.id) : 1 };
  }));
}
export const demoArtworkName = (art: DemoArtwork) => `${art.direction}-${String(art.index + 1).padStart(2, '0')}-${art.width}x${art.height}-v${art.version || 1}-示意图.png`;
const originals = new Map<string, Promise<HTMLImageElement>>();
function loadPhoto(url: string) {
  if (!originals.has(url)) originals.set(url, new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image(); img.onload = () => resolve(img); img.onerror = () => { originals.delete(url); reject(new Error('示例照片读取失败，请重试。')); }; img.src = url;
  }));
  return originals.get(url)!;
}
/** Code-rendered demo layouts, never AI outputs or review evidence. Display and export share these bytes. */
export async function renderDemoArtwork(art: DemoArtwork): Promise<Blob> {
  if (![art.width, art.height].every(n => Number.isInteger(n) && n > 0 && n <= 8192) || art.width*art.height>24000000) throw new Error('演示尺寸超出范围。');
  const [chair, scene] = await Promise.all([loadPhoto('/images/chair.jpg'), loadPhoto('/images/interior.jpg')]);
  await document.fonts.ready;
  const canvas = document.createElement('canvas'); canvas.width = art.width; canvas.height = art.height;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法绘制示意图。');
  if (art.modules) {
    let y=0;
    for (const row of art.modules) { const blob=await renderDemoArtwork({...row,width:art.width});const bitmap=await createImageBitmap(blob);ctx.drawImage(bitmap,0,y);bitmap.close();y+=row.height; }
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('集成预览编码失败。')),'image/png'));
  }
  const w = art.width, h = art.height, footer = 58 * w / 1200, body = h - footer, unit = w / 1200;
  const photo = (image: HTMLImageElement, x: number, y: number, width: number, height: number, detail = false) => {
    let sw = image.width, sh = image.height, sx = 0, sy = 0;
    if (detail) { sw *= .58; sh *= .38; sx = image.width * .21; sy = image.height * .3; }
    const ratio = Math.max(width / sw, height / sh), cw = width / ratio, ch = height / ratio;
    ctx.drawImage(image, sx + (sw - cw) / 2, sy + (sh - ch) / 2, cw, ch, x, y, width, height);
  };
  const text = (value: string, x: number, y: number, width: number, size: number, color: string, weight = 400) => {
    ctx.fillStyle = color; ctx.font = `${weight} ${size * unit}px "Microsoft YaHei", sans-serif`; ctx.textBaseline = 'top';
    let line = '', row = 0;
    for (const char of value) {
      if (char === '\n' || ctx.measureText(line + char).width > width) { ctx.fillText(line, x, y + row++ * size * unit * 1.5); line = char === '\n' ? '' : char; } else line += char;
    }
    ctx.fillText(line, x, y + row * size * unit * 1.5);
  };
  const detail = art.index === 1, lifestyle = art.index === 2;
  const style = art.style || defaultDemoStyle;
  const light = style.tone === 'warm' ? '#eee5d8' : style.tone === 'cool' ? '#dbe6ee' : '#e6ecee';
  const dark = style.tone === 'warm' ? '#514135' : style.tone === 'cool' ? '#253e58' : art.direction === 'D2' ? '#253d37' : '#233446';
  ctx.fillStyle = art.direction === 'D1' || style.layout === 'airy' ? light : dark; ctx.fillRect(0, 0, w, h);
  if (['centered','split','editorial','caption','fullbleed'].includes(style.layout)) {
    ctx.fillStyle=light;ctx.fillRect(0,0,w,body);
    const source=lifestyle?scene:chair;
    if(style.layout==='centered') {photo(source,w*.22,body*.22,w*.56,body*.62,detail);text(art.copy,w*.12,body*.07,w*.76,48,dark,700);}
    if(style.layout==='split') {photo(source,0,0,w*.52,body,detail);text('LOOM / '+art.direction,w*.59,body*.16,w*.35,22,dark);text(art.copy,w*.59,body*.28,w*.34,50,dark,700);}
    if(style.layout==='editorial') {photo(scene,w*.06,body*.08,w*.6,body*.6);photo(chair,w*.55,body*.37,w*.39,body*.5,detail);text(art.copy,w*.06,body*.74,w*.44,40,dark,700);}
    if(style.layout==='caption') {photo(source,w*.07,body*.05,w*.86,body*.65,detail);text('LOOM / '+art.direction,w*.07,body*.75,w*.86,22,dark);text(art.copy,w*.07,body*.82,w*.86,46,dark,700);}
    if(style.layout==='fullbleed') {photo(source,0,0,w,body,detail);ctx.fillStyle='#172330cc';ctx.fillRect(w*.05,body*.72,w*.9,body*.22);text(art.copy,w*.09,body*.76,w*.82,46,'#fff',700);}
  } else if (style.layout === 'airy') {
    photo(lifestyle ? scene : chair, w * .18, body * .32, w * .64, body * .58, detail);
    text('LOOM / ' + art.direction, w * .1, body * .07, w * .8, 22, dark);
    text(art.copy, w * .1, body * .14, w * .8, 48, dark, 700);
  } else if (style.layout === 'focus') {
    photo(lifestyle ? scene : chair, 0, 0, w, body * .72, detail);
    ctx.fillStyle = dark; ctx.fillRect(0, body * .72, w, body * .28);
    text('LOOM / ' + art.direction, w * .07, body * .76, w * .86, 20, '#fff');
    text(art.copy, w * .07, body * .82, w * .86, 50, '#fff', 700);
  } else if (art.direction === 'D1') {
    photo(lifestyle ? scene : chair, w * .26, body * .3, w * .74, body * .7, detail);
    if (lifestyle) photo(chair, w * .65, body * .54, w * .3, body * .42);
    text('LOOM / SPRING', w * .08, body * .07, w * .85, 24, '#52687c');
    text(art.copy, w * .08, body * .14, w * .78, 64, '#233446', 700);
    text(detail ? '02 / TEXTURE' : lifestyle ? '03 / LIVING' : '01 / COMFORT', w * .08, body * .88, w * .5, 20, '#233446');
  } else if (art.direction === 'D2') {
    photo(detail ? chair : scene, 0, 0, w, body * .7, detail);
    if (!detail) { ctx.fillStyle = '#fff'; ctx.fillRect(w * .58 - 8, body * .32 - 8, w * .34 + 16, body * .42 + 16); photo(chair, w * .58, body * .32, w * .34, body * .42); }
    text('LOOM / SPRING', w * .08, body * .77, w * .8, 24, '#fff');
    text(art.copy, w * .08, body * .82, w * .84, 52, '#fff', 700);
  } else {
    photo(lifestyle ? scene : chair, 0, 0, w * .55, body, detail);
    text('LOOM / SPRING', w * .61, body * .12, w * .34, 20, '#fff');
    text(art.copy, w * .61, body * .23, w * .33, 58, '#fff', 700);
    text(`${String(art.index + 1).padStart(2, '0')} / ${detail ? 'TEXTURE' : lifestyle ? 'LIVING' : 'FORM'}`, w * .61, body * .7, w * .34, 22, '#d5dfe7');
  }
  ctx.fillStyle = '#f6f8fa'; ctx.fillRect(0, body, w, footer);
  text('版式示意 · 非生成图片 · 非审核交付', w * .06, body + footer * .3, w * .9, 22, '#526173');
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('示意图编码失败。')), 'image/png'));
}
export async function demoArtworkArchive(rows: DemoArtwork[], images: Map<string, Blob>): Promise<Blob> {
  if (!rows.length) throw new Error('尚未选择图片。');
  const files: Record<string, Uint8Array> = { '演示说明.txt': strToU8('这些 PNG 是代码排版的示意图，使用项目自带照片；不是模型生成结果，未执行真实终检。\n') };
  for (const row of rows) {
    const blob = images.get(row.id); if (!blob) throw new Error(`${row.direction} 图片尚未准备完成。`);
    files[demoArtworkName(row)] = new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => zip(files, { level: 0 }, (error, bytes) => error ? reject(error) : resolve(new Blob([new Uint8Array(bytes).buffer], { type: 'application/zip' }))));
}
