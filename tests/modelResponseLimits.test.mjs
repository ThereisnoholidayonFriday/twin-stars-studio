import { describe, it, expect, vi } from 'vitest';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { once } from 'node:events';
import { readLimitedBody } from '../server/limitedBody.cjs';
import { forwardModel, readModelJson, MODEL_RESPONSE_LIMITS } from '../server/modelBridge.mjs';

const input = action => ({ action, token: 'fixture-key', prompt: 'fixture', messages: [{ role: 'user', content: 'fixture' }], config: { baseUrl: 'https://models.example/v1', modelId: 'fixture', protocol: 'openai' } });

describe('bounded model response parsing', () => {
  it.each([
    ['models', 4], ['chat', 16], ['test', 16], ['image', 80],
  ])('bounds %s to %i MiB before buffering declared excess', async (action, mib) => {
    const canceled = vi.fn();
    const fetcher = vi.fn(async () => new Response(new ReadableStream({ cancel: canceled }), {
      headers: { 'content-length': String(mib * 1024 * 1024 + 1) },
    }));
    const result = await forwardModel(input(action), fetcher);
    expect(result).toMatchObject({ ok: false, errorCategory: 'response' });
    expect(result.error).toContain(`${mib} MB`);
    expect(canceled).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects chunked JSON without Content-Length at the decoded text limit', async () => {
    let chunks = 0;
    const canceled = vi.fn();
    const body = new ReadableStream({
      pull(controller) { chunks++; controller.enqueue(new Uint8Array(1024 * 1024)); },
      cancel: canceled,
    }, { highWaterMark: 0 });
    await expect(readModelJson(new Response(body))).rejects.toMatchObject({ code: 'MODEL_RESPONSE_TOO_LARGE', limitBytes: MODEL_RESPONSE_LIMITS.text });
    expect(chunks).toBe(17);
    expect(canceled).toHaveBeenCalledOnce();
  });

  it('preserves UTF-8 JSON split across arbitrary byte boundaries', async () => {
    const text = JSON.stringify({ content: '准确文案：产品宽度 100 cm。✨' });
    const encoded = Buffer.from(text);
    let cursor = 0;
    const body = new ReadableStream({ pull(controller) {
      if (cursor === encoded.length) controller.close(); else controller.enqueue(encoded.subarray(cursor, ++cursor));
    } });
    expect(await readModelJson(new Response(body))).toEqual(JSON.parse(text));
  });

  it('enforces the decoded-byte cap on real gzip expansion over loopback only', async () => {
    const compressed = gzipSync(Buffer.alloc(256 * 1024, 'x'));
    expect(compressed.length).toBeLessThan(1024);
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Length': compressed.length });
      res.end(compressed);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}`);
      await expect(readLimitedBody(response, { maxBytes: 64 * 1024 })).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('cancels stalled decoded body immediately on stop and does not parse partial JSON', async () => {
    const canceled = vi.fn();
    const controller = new AbortController();
    const fetcher = vi.fn(async () => new Response(new ReadableStream({
      start(stream) { stream.enqueue(Buffer.from('{"choices":')); }, cancel: canceled,
    })));
    const pending = forwardModel(input('chat'), fetcher, controller.signal);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    controller.abort();
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.error).toContain('请求已停止');
    expect(result.text).toBeUndefined();
    expect(canceled).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('does not wait for an uncooperative cancel callback before reporting the limit', async () => {
    const body = new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(65)); },
      cancel() { return new Promise(() => {}); },
    }, { highWaterMark: 0 });
    await expect(readLimitedBody(new Response(body), { maxBytes: 64 })).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
  });
});
