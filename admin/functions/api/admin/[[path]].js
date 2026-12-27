// Cloudflare Pages Function: same-origin proxy for /api/admin/*.
//
// The admin site is served from vocl-demo-admin.pages.dev; all admin API
// calls stay same-origin (reliable in Brave with Shields on — no cross-origin
// fetch to *.workers.dev). The real Worker URL lives only in the Pages
// secret WORKER_URL (Dashboard -> Pages project -> Settings -> Environment
// variables), never in client JS.
//
// Set WORKER_URL to the deployed Bharat Worker origin, e.g.
//   https://vocl-for-bharat.<account>.workers.dev   (no trailing slash)

export async function onRequest(context) {
  const { request, env } = context;
  const workerUrl = (env.WORKER_URL || '').trim().replace(/\/+$/, '');

  if (!workerUrl) {
    return new Response(
      JSON.stringify({
        error: 'Server misconfigured: WORKER_URL secret is not set on Cloudflare Pages.',
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const url = new URL(request.url);

  // Non-sensitive reachability check: confirms WORKER_URL reaches the real
  // Worker without exposing the URL itself.
  if (url.pathname === '/api/admin/health') {
    let upstreamStatus = 0;
    try {
      const upstream = await fetch(`${workerUrl}/health`);
      upstreamStatus = upstream.status;
    } catch {
      upstreamStatus = 502;
    }
    return new Response(JSON.stringify({ ok: upstreamStatus === 200, upstreamStatus }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const target = `${workerUrl}${url.pathname}${url.search}`;

  const headers = new Headers();
  const authorization = request.headers.get('Authorization');
  if (authorization) headers.set('Authorization', authorization);
  const contentType = request.headers.get('Content-Type');
  if (contentType) headers.set('Content-Type', contentType);

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  let upstream;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'follow',
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Worker unreachable: ${err instanceof Error ? err.message : 'network error'}` }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const responseHeaders = new Headers();
  const upstreamContentType = upstream.headers.get('Content-Type');
  if (upstreamContentType) responseHeaders.set('Content-Type', upstreamContentType);
  responseHeaders.set('Cache-Control', 'no-store');

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
