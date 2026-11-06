import { useEffect, useState } from 'react';

type Entry = { promise: Promise<string>; users: number; url?: string; touched: number };
const cache = new Map<string, Entry>();
let queue = Promise.resolve();
function trim() {
  const unused = [...cache].filter(([,v]) => !v.users && v.url).sort((a,b) => a[1].touched-b[1].touched);
  while (cache.size > 24 && unused.length) {
    const [key,entry] = unused.shift()!; cache.delete(key);
    if(entry.url !== key) URL.revokeObjectURL(entry.url!);
  }
}
/** Original URLs remain on assets and requests. Only the canvas display uses a
 * bounded, shared preview cache, avoiding repeated full-size GPU textures. */
export function useImageThumbnail(source: string, enabled: boolean) {
  const [preview,setPreview] = useState<{source:string;url:string}>();
  useEffect(() => {
    if(!enabled || !source) return;
    let active=true,entry=cache.get(source);
    if(!entry) {
      entry={users:0,touched:Date.now(),promise:Promise.resolve(source)};
      const current=entry;
      current.promise=queue.then(async()=>{
        let bitmap: ImageBitmap | undefined;
        try {
          const response=await fetch(source); if(!response.ok) throw Error('preview');
          bitmap=await createImageBitmap(await response.blob(),{resizeWidth:1280,resizeQuality:'high'});
          const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
          canvas.getContext('2d')!.drawImage(bitmap,0,0);
          current.url=URL.createObjectURL(await canvas.convertToBlob({type:'image/webp',quality:0.9}));
        } catch { current.url=source; } finally { bitmap?.close(); }
        trim(); return current.url!;
      });
      queue=current.promise.then(()=>{},()=>{}); cache.set(source,current);
    }
    entry.users++; entry.touched=Date.now();
    void entry.promise.then(url=>{if(active)setPreview({source,url});});
    return ()=>{active=false;entry!.users--;trim();};
  },[source,enabled]);
  return !enabled ? source : preview?.source === source ? preview.url : undefined;
}
