import { describe, expect, it, vi } from 'vitest';
import { ApiHttpError, ApiNetworkError, createPrintApi } from '../src/api/client';

const KEY = 'k'.repeat(32);

function api(fetchFn: typeof fetch) {
  return createPrintApi({ apiUrl: 'http://api.test', printKey: KEY, fetchFn });
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('createPrintApi', () => {
  it('getQueue: GET con X-Print-Key y timeout', async () => {
    const fetchFn = vi.fn(async () => json(200, { orders: [{ _id: 'a' }] }));
    expect(await api(fetchFn).getQueue()).toEqual([{ _id: 'a' }]);
    expect(fetchFn).toHaveBeenCalledWith(
      'http://api.test/api/print/queue',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ 'X-Print-Key': KEY }),
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('ack: POST a /api/print/:id/ack', async () => {
    const fetchFn = vi.fn(async () => json(200, { ok: true, impresoAt: 'x' }));
    expect(await api(fetchFn).ack('abc')).toEqual({ ok: true, impresoAt: 'x' });
    expect(fetchFn).toHaveBeenCalledWith(
      'http://api.test/api/print/abc/ack',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('error HTTP con status y code de §10', async () => {
    const fetchFn = vi.fn(async () =>
      json(409, { error: { code: 'NOT_CONFIRMED', message: 'El pedido ya no está confirmado.' } }),
    );
    const error = await api(fetchFn)
      .ack('a')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiHttpError);
    expect(error).toMatchObject({ status: 409, code: 'NOT_CONFIRMED' });
  });

  it('error HTTP sin cuerpo JSON (proxy): code null', async () => {
    const fetchFn = vi.fn(async () => new Response('Bad Gateway', { status: 502 }));
    await expect(api(fetchFn).getQueue()).rejects.toMatchObject({ status: 502, code: null });
  });

  it('error de red y timeout → ApiNetworkError', async () => {
    const sinRed = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(api(sinRed).getQueue()).rejects.toBeInstanceOf(ApiNetworkError);

    const timeout = vi.fn(async () => {
      throw new DOMException('timeout', 'TimeoutError');
    });
    await expect(api(timeout).getQueue()).rejects.toThrow(new ApiNetworkError('timeout'));
  });
});
