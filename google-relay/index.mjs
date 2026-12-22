// Never log a request, provider response or exception. Only Google receives the grant.
const google = 'https://oauth2.googleapis.com/token';
const noStore = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const fail = status => new Response(null, { status, headers: noStore });
const json = data => Response.json(data, { headers: noStore });

function parseGrant(body, id) {
  const form = new URLSearchParams(body);
  if (form.get('client_id') !== id) return;
  const type = form.get('grant_type');
  let keys = ['client_id', 'grant_type'];
  if (type === 'authorization_code') {
    keys.push('code', 'redirect_uri', 'code_verifier');
    const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/oauth2\/callback$/.exec(form.get('redirect_uri'))?.[1];
    if (!port || Number(port) > 65535 || !/^[A-Za-z0-9_-]{43}$/.test(form.get('code_verifier'))) return;
  } else if (type === 'refresh_token') {
    keys.push('refresh_token');
  } else return;
  if ([...form].length !== keys.length || keys.some(key => !form.get(key))) return;
  return form;
}

async function token(request, env) {
  const size = Number(request.headers.get('content-length'));
  if (!Number.isInteger(size) || size < 1 || size > 16384) return fail(413);
  if (request.headers.get('content-type') !== 'application/x-www-form-urlencoded') return fail(415);
  const form = parseGrant(await request.text(), env.GOOGLE_CLIENT_ID);
  if (!form) return fail(400);
  form.set('client_secret', env.GOOGLE_CLIENT_SECRET);
  const result = await fetch(google, {
    method: 'POST', body: form, redirect: 'manual', signal: AbortSignal.timeout(12000),
  });
  if (!result.ok) return fail(result.status === 400 ? 400 : 502);
  const { access_token, token_type, refresh_token, expires_in, scope } = await result.json();
  if (!access_token || token_type !== 'Bearer' || !Number.isSafeInteger(expires_in)) return fail(502);
  return json({ access_token, token_type, refresh_token, expires_in, scope });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.protocol !== 'https:' || url.search || request.headers.has('Origin')) return fail(400);
      if (!env.GOOGLE_CLIENT_ID?.endsWith('.apps.googleusercontent.com') || !env.GOOGLE_CLIENT_SECRET) return fail(503);
      if (url.pathname === '/client' && request.method === 'GET') return json({ client_id: env.GOOGLE_CLIENT_ID });
      if (url.pathname !== '/token' || request.method !== 'POST') return fail(404);
      const key = request.headers.get('CF-Connecting-IP');
      if (!key || !(await env.TOKEN_LIMIT.limit({ key })).success) return fail(429);
      return await token(request, env);
    } catch {
      return fail(502);
    }
  },
};
