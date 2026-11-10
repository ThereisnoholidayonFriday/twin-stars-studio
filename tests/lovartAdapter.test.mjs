import { it, expect, vi } from 'vitest';
import { normalizeLovartResult } from '../desktop/lovart-adapter.cjs';
import { createLovartAdapter } from '../desktop/lovart-adapter.cjs';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
it('can cancel its own run before connection without claiming remote cancellation',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'lovart-abort-'));
  try{
    await fs.writeFile(path.join(directory,'lovart-connection.json'),JSON.stringify({endpoint:'https://offline.invalid',toolName:'image',fields:{prompt:'prompt',image:'image'}}));
    const credentials={list:vi.fn(async()=>[])};
    const adapter=createLovartAdapter(directory,credentials);
    const pending=adapter.generate({}, {runId:'run-one'}).catch(error=>error);
    adapter.abortRun('run-one');
    expect((await pending).name).toBe('AbortError');
    expect(credentials.list).not.toHaveBeenCalled();
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});
it('records actual mapped Lovart result metadata without inventing completed status or model', () => {
  const pending = normalizeLovartResult({ structuredContent: { task_id: 'actual-123', status: 'pending' } }, {});
  expect(pending.taskId).toBe('actual-123'); expect(pending.images).toEqual([]); expect(pending.lovartResult.model).toBeUndefined();
  const raw = { structuredContent: { data: { id: 'actual-124', state: 'completed', image: 'https://example.com/image.png', project: 'P42', model: 'vertex/nano-banana-2-1', resolution: '2K', url: 'https://example.com/artifact' } } };
  const result = normalizeLovartResult(raw, { resultPaths: { task_id: 'data.id', status: 'data.state', image_url: 'data.image', project_id: 'data.project', model: 'data.model', resolution: 'data.resolution', url: 'data.url' } });
  expect(result.raw).toBe(raw); expect(result.images).toEqual(['https://example.com/image.png']); expect(result.lovartResult.project_id).toBe('P42');
});
