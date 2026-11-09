import { useEffect, useState } from 'react';
import { createImageThumbnail, type ThumbnailSourceSize } from '../imageThumbnail';

type Entry = { promise: Promise<string | undefined>; users: number; url?: string; touched: number; size?: ThumbnailSourceSize; blob?: Blob };
const cache = new Map<string, Entry>();
let queue = Promise.resolve();
function trim() {
  const unused = [...cache].filter(([,v]) => !v.users && v.url).sort((a,b) => a[1].touched-b[1].touched);
  while (cache.size > 24 && unused.length) {
    const [key,entry] = unused.shift()!; cache.delete(key);
    if(entry.url !== key) URL.revokeObjectURL(entry.url!);
  }
}
/** Retain one shared decode for all displayed references to the same asset. */
export function retainImageThumbnail(source: string, size?: ThumbnailSourceSize, blob?: Blob) {
    let entry=cache.get(source);
    if(!entry) {
      entry={users:0,touched:Date.now(),promise:Promise.resolve(source)};
      const current=entry;
      current.promise=queue.then(async()=>{
        // Let the imported nodes paint before converting multi-megabyte sources.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (!current.users) {
          if (cache.get(source) === current) cache.delete(source);
          return undefined;
        }
        try {
          current.url=await createImageThumbnail(source, current.size, current.blob);
        } catch { current.url=source; }
        finally { current.blob=undefined; }
        trim(); return current.url!;
      });
      queue=current.promise.then(()=>{},()=>{}); cache.set(source,current);
    }
    if (size && size.width > 0 && size.height > 0) entry.size = size;
    if (blob && !entry.url) entry.blob = blob;
    entry.users++; entry.touched=Date.now();
    let released=false;
    return { url: entry.url, promise: entry.promise, release: () => {
      if (released) return;
      released=true; entry!.users--; trim();
    }};
}
/** Reuse uploaded bytes before the asset's data URL reaches any preview. The
 * temporary lease is released after encoding; original asset bytes are untouched. */
export function primeImageThumbnail(source: string, size: ThumbnailSourceSize, blob: Blob) {
  const retained = retainImageThumbnail(source, size, blob);
  return retained.promise.finally(retained.release);
}
/** Original URLs remain on assets and requests. Only the canvas display uses a
 * bounded, shared preview cache, avoiding repeated full-size GPU textures. */
export function useImageThumbnail(source: string, enabled: boolean, size?: ThumbnailSourceSize) {
  const [preview,setPreview] = useState<{source:string;url:string}>();
  const width = size?.width, height = size?.height;
  useEffect(() => {
    if(!enabled || !source) return;
    let active=true;
    const retained = retainImageThumbnail(source, width && height ? { width, height } : undefined);
    if (retained.url) setPreview({source,url:retained.url});
    else void retained.promise.then(url=>{if(active && url)setPreview({source,url});});
    return ()=>{active=false;retained.release();};
  },[source,enabled,width,height]);
  return !enabled ? source : preview?.source === source ? preview.url : undefined;
}
