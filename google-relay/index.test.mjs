import { afterEach, describe, expect, it, vi } from 'vitest';
import relay from './index.mjs';

const env = {
  GOOGLE_CLIENT_ID: 'sample.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'fixture',
  TOKEN_LIMIT: { limit: async () => ({ success: true }) },
};
const base = 'https://auth.example.org';
const grant = {
  grant_type: 'authorization_code', code: 'sample-code', client_id: env.GOOGLE_CLIENT_ID,
  redirect_uri: 'http://127.0.0.1:49001/oauth2/callback', code_verifier: 'a'.repeat(43),
};
const refresh = { grant_type: 'refresh_token', client_id: env.GOOGLE_CLIENT_ID, refresh_token: 'sample-refresh' };
function post(fields, headers = {}, settings = env) {
  const body = new URLSearchParams(fields).toString();
  return relay.fetch(new Request(base + '/token', {
    method: 'POST', body, headers: {
      'CF-Connecting-IP': '192.0.2.1', 'Content-Length': String(body.length),
      'Content-Type': 'application/x-www-form-urlencoded', ...headers,
    },
  }), settings);
}
afterEach(() => vi.unstubAllGlobals());

describe('desktop token relay', () => {
  it('only publishes the client id and fails closed when not provisioned', async () => {
    const request = new Request(base + '/client');
    const res = await relay.fetch(request, env);
    expect(await res.json()).toEqual({ client_id: env.GOOGLE_CLIENT_ID });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await relay.fetch(request, {})).status).toBe(503);
  });

  it.each([grant, refresh])('forwards only $grant_type to Google and filters the response', async fields => {
    const tokens = { token_type: 'Bearer', access_token: 'sample', expires_in: 3600, refresh_token: 'new' };
    const upstream = vi.fn(async () => Response.json({ ...tokens, extra: 'never reflected' }));
    vi.stubGlobal('fetch', upstream);
    const res = await post(fields);
    expect(await res.json()).toEqual(tokens);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(upstream).toHaveBeenCalledTimes(1);
    const [url, options] = upstream.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(options.redirect).toBe('manual');
    expect(Object.fromEntries(options.body)).toEqual({ ...fields, client_secret: env.GOOGLE_CLIENT_SECRET });
  });

  it('rejects invalid grants, browser calls and unbounded bodies before forwarding', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    for (const fields of [
      { ...grant, redirect_uri: 'https://example.org/callback' }, { ...grant, code_verifier: '' },
      { ...grant, client_id: 'other' }, { ...grant, client_secret: 'other' },
      { ...refresh, grant_type: 'other' }, { ...refresh, refresh_token: '' },
      [...Object.entries(grant), ['code', 'duplicate']],
    ]) expect((await post(fields)).status).toBe(400);
    expect((await post(grant, { Origin: base })).status).toBe(400);
    expect((await post(grant, { 'Content-Length': '20000' })).status).toBe(413);
    expect((await post(grant, {}, { ...env, TOKEN_LIMIT: { limit: async () => ({ success: false }) } })).status).toBe(429);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('does not expose provider error bodies or exceptions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('private', { status: 400 }))
      .mockResolvedValueOnce(Response.redirect('https://example.org'))
      .mockRejectedValueOnce(new Error('private')));
    for (const status of [400, 502, 502]) {
      const res = await post(grant);
      expect(res.status).toBe(status);
      expect(await res.text()).toBe('');
    }
  });
});
