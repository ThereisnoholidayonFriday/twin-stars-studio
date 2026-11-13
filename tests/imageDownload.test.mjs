import { describe, it, expect, vi } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readImageBytes, publicImageAddress, IMAGE_DOWNLOAD_LIMIT } from '../desktop/image-download.cjs';

const source = 'https://images.example/generated.png';
const publicDns = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=', 'base64');
const response = () => new Response(png, { headers: { 'content-type': 'image/png' } });

describe('untrusted image download boundary', () => {
  it('loads inline image data without network and preserves the bytes', async () => {
    const fetcher = vi.fn();
    expect(await readImageBytes(`data:image/png;base64,${png.toString('base64')}`, { fetcher })).toEqual(png);
    await expect(readImageBytes('data:text/html;base64,YQ==', { fetcher })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    'http://images.example/a.png', 'https://127.0.0.1/a.png', 'https://0x7f000001/a.png',
    'https://[::1]/a.png', 'https://[::ffff:7f00:1]/a.png', 'https://10.0.0.1/a.png',
    'https://localhost/a.png', 'https://metadata.internal/a.png', 'file:///a.png',
    'https://user:secret@images.example/a.png',
  ])('blocks unsafe initial destination %s before fetch', async value => {
    const fetcher = vi.fn();
    await expect(readImageBytes(value, { lookup: publicDns, fetcher })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(['127.0.0.1', '169.254.169.254', '192.168.1.3', '100.64.0.1', '2001:0db8:0000:0000::1', '2001:0000::1'])('rejects a private/reserved DNS answer %s', async address => {
    const fetcher = vi.fn();
    const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }, { address, family: address.includes(':') ? 6 : 4 }]);
    await expect(readImageBytes(source, { fetcher, lookup })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('follows explicitly checked HTTPS redirects without forwarding credentials', async () => {
    const canceled = vi.fn();
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(new ReadableStream({ cancel: canceled }), {
      status: 302, headers: { location: 'https://cdn.example/final.png' },
    })).mockResolvedValueOnce(response());
    const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
    expect(await readImageBytes(source, { fetcher, lookup })).toEqual(png);
    expect(lookup.mock.calls.map(call => call[0])).toEqual(['images.example', 'cdn.example']);
    expect(fetcher.mock.calls[1][0]).toBe('https://cdn.example/final.png');
    for (const [, options] of fetcher.mock.calls) {
      expect(options.redirect).toBe('manual');
      expect(options.credentials).toBe('omit');
      expect(options.headers).not.toHaveProperty('Authorization');
      expect(options.dispatcher).toBeDefined();
    }
    expect(canceled).toHaveBeenCalledOnce();
  });

  it.each(['http://127.0.0.1/secret', 'https://127.0.0.1/secret', 'http://cdn.example/file', 'file:///secret'])('blocks redirect to %s without requesting it', async location => {
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { location } }));
    await expect(readImageBytes(source, { fetcher, lookup: publicDns, trustedLocalModelBaseUrls: ['http://127.0.0.1'] })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects a transport that secretly followed a redirect, even on HTTP 200', async () => {
    const result = response();
    Object.defineProperty(result, 'url', { value: 'http://127.0.0.1/secret' });
    await expect(readImageBytes(source, { fetcher: async () => result, lookup: publicDns })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
  });

  it('only permits loopback image URLs on the configured local model origin', async () => {
    const fetcher = vi.fn(async () => response());
    expect(await readImageBytes('http://127.0.0.1:8188/output/a.png', {
      fetcher, trustedLocalModelBaseUrls: ['http://127.0.0.1:8188/v1'],
    })).toEqual(png);
    await expect(readImageBytes('http://127.0.0.1:9000/a.png', {
      fetcher, trustedLocalModelBaseUrls: ['http://127.0.0.1:8188/v1'],
    })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('does not let a trusted local model redirect to another origin', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://images.example/a.png' } }));
    await expect(readImageBytes('http://localhost:8188/a.png', {
      fetcher, lookup: async () => [{ address: '127.0.0.1', family: 4 }], trustedLocalModelBaseUrls: ['http://localhost:8188/v1'],
    })).rejects.toMatchObject({ code: 'IMAGE_DESTINATION_BLOCKED' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('pins a single validated localhost lookup for a real loopback connection', async () => {
    let auth;
    const server = createServer((request, result) => { auth = request.headers.authorization; result.end(png); });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://localhost:${server.address().port}`;
    // A second resolution would return a different target. The connector must reuse the first result.
    const lookup = vi.fn().mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
      .mockResolvedValue([{ address: '10.0.0.1', family: 4 }]);
    try {
      expect(await readImageBytes(`${origin}/output.png`, { trustedLocalModelBaseUrls: [`${origin}/v1`], lookup })).toEqual(png);
      expect(lookup).toHaveBeenCalledOnce();
      expect(auth).toBeUndefined();
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('detects loops and limits distinct redirect chains', async () => {
    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { location: source } }));
    await expect(readImageBytes(source, { fetcher: loop, lookup: publicDns })).rejects.toMatchObject({ code: 'IMAGE_REDIRECT_LOOP' });
    expect(loop).toHaveBeenCalledOnce();
    let count = 0;
    const chain = vi.fn(async () => new Response(null, { status: 302, headers: { location: `/next-${++count}` } }));
    await expect(readImageBytes(source, { fetcher: chain, lookup: publicDns })).rejects.toMatchObject({ code: 'IMAGE_REDIRECT_LIMIT' });
    expect(chain).toHaveBeenCalledTimes(6);
  });

  it('cancels an oversized declared response before reading a chunk', async () => {
    const canceled = vi.fn();
    const body = new ReadableStream({ cancel: canceled });
    const fetcher = vi.fn(async () => new Response(body, { headers: { 'content-length': `${IMAGE_DOWNLOAD_LIMIT + 1}` } }));
    await expect(readImageBytes(source, { fetcher, lookup: publicDns })).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' });
    expect(canceled).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('stops no-length chunks at the streaming limit instead of reading the whole response', async () => {
    const canceled = vi.fn();
    let pulled = 0;
    const chunk = new Uint8Array(16 * 1024 * 1024);
    const body = new ReadableStream({ pull(controller) { pulled++; controller.enqueue(chunk); }, cancel: canceled }, { highWaterMark: 0 });
    await expect(readImageBytes(source, { fetcher: async () => new Response(body), lookup: publicDns })).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' });
    expect(pulled).toBe(4);
    expect(canceled).toHaveBeenCalledOnce();
  });

  it('aborts stalled body and DNS waiting without replaying the image request', async () => {
    const controller = new AbortController();
    const canceled = vi.fn();
    const fetcher = vi.fn(async () => new Response(new ReadableStream({ cancel: canceled })));
    const download = readImageBytes(source, { fetcher, lookup: publicDns, signal: controller.signal });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    controller.abort();
    await expect(download).rejects.toMatchObject({ name: 'AbortError' });
    expect(canceled).toHaveBeenCalledOnce();
    const beforeDns = new AbortController();
    const dnsPending = readImageBytes(source, { fetcher, lookup: () => new Promise(() => {}), signal: beforeDns.signal });
    beforeDns.abort();
    await expect(dnsPending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('bounds a stalled image body by a download timeout without retry', async () => {
    const canceled = vi.fn();
    const fetcher = vi.fn(async () => new Response(new ReadableStream({ cancel: canceled })));
    await expect(readImageBytes(source, { fetcher, lookup: publicDns, timeoutMs: 30 })).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(canceled).toHaveBeenCalledOnce();
  });

  it('accepts public IPv4/IPv6 and rejects mapped/transition/private addresses', () => {
    for (const ip of ['93.184.216.34', '2606:4700:4700::1111']) expect(publicImageAddress(ip)).toBe(true);
    for (const ip of ['::ffff:8.8.8.8', '2002:7f00:1::', 'fc00::1', '0.0.0.0', '224.0.0.1', '198.18.0.1']) expect(publicImageAddress(ip)).toBe(false);
  });
});
