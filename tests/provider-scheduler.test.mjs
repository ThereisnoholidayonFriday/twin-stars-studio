import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { modelServiceError } from '../server/modelServiceError.mjs';
const { createProviderScheduler } = createRequire(import.meta.url)('../desktop/provider-scheduler.cjs');
const config = { id: 'one', baseUrl: 'https://provider.example/v1', concurrency: 4 };
function setup() { let time = 0; const sleeps = []; return { sleeps, run: createProviderScheduler({ now: () => time, sleep: async ms => { sleeps.push(ms); time += ms; }, state: new Map() }) }; }
describe('provider account throttling', () => {
  it('honors Retry-After and recovers a rejected request', async () => {
    const t = setup(), events = []; let calls = 0;
    const result = await t.run({ config, token: 'secret', progress: e => events.push(e), invoke: async () => ++calls === 1 ? { ok: false, httpStatus: 429, errorCategory: 'rate_limit', retryAfterMs: 42000 } : { ok: true } });
    expect(result.ok).toBe(true); expect(calls).toBe(2); expect(t.sleeps.reduce((a,b) => a+b, 0)).toBe(42000);
    expect(events.find(e => e.stage === 'rate_limited').delayMs).toBe(42000);
    expect(JSON.stringify(events)).not.toContain('secret');
  });
  it('bounds rate retries and never replays quota, timeout or accepted tasks', async () => {
    for (const response of [{ ok:false, httpStatus:429, errorCategory:'quota' }, { ok:false, httpStatus:504, errorCategory:'provider_timeout' }, { ok:false, httpStatus:429, errorCategory:'rate_limit', taskId:'accepted' }]) {
      const t = setup(); let calls = 0; await t.run({ config, invoke: async () => { calls++; return response; } }); expect(calls).toBe(1);
    }
    let calls = 0; await setup().run({ config, invoke: async () => { calls++; return { ok:false, httpStatus:429, errorCategory:'rate_limit' }; } }); expect(calls).toBe(3);
  });
  it('shares cooldown across model aliases and supports cancelling a wait', async () => {
    const t = setup();
    await t.run({ config, token:'same', invoke: async () => ({ ok:false, httpStatus:429, errorCategory:'rate_limit', retryAfterMs:121000 }) });
    await t.run({ config:{...config,id:'alias'}, token:'same', invoke:async () => ({ok:true}) });
    expect(t.sleeps.reduce((a,b)=>a+b,0)).toBe(121000);
    const controller = new AbortController(); controller.abort(new Error('paused'));
    await expect(t.run({config,signal:controller.signal,invoke:async()=>({ok:true})})).rejects.toThrow('paused');
  });
  it('parses cooldown headers and separates exhausted balance from rate limits', async () => {
    const error = await modelServiceError(new Response(JSON.stringify({error:{code:'rate_limit_exceeded'}}), { status:429, headers:{'retry-after':'17','x-ratelimit-reset-tokens':'1m2s'} }));
    expect(error.category).toBe('rate_limit'); expect(error.retryAfterMs).toBe(62000);
    const quota = await modelServiceError(new Response(JSON.stringify({error:{message:'insufficient quota'}}), {status:429})); expect(quota.category).toBe('quota');
  });
});
