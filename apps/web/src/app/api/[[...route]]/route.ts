import { buildApp, getDatabaseContext } from '@proflux/api';
import type { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type FastifyApp = Awaited<ReturnType<typeof buildApp>>;

const globalCache = globalThis as unknown as {
  __profluxFastifyPromise?: Promise<FastifyApp>;
};

async function getFastifyApp(): Promise<FastifyApp> {
  if (!globalCache.__profluxFastifyPromise) {
    globalCache.__profluxFastifyPromise = (async () => {
      const dbCtx = await getDatabaseContext();
      const app = await buildApp(dbCtx);
      await app.ready();
      return app;
    })().catch((err) => {
      globalCache.__profluxFastifyPromise = undefined;
      throw err;
    });
  }
  return globalCache.__profluxFastifyPromise;
}

async function handleProxy(req: NextRequest) {
  try {
    const app = await getFastifyApp();
    const url = `${req.nextUrl.pathname}${req.nextUrl.search}`;

    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (lower !== 'host' && lower !== 'content-length') {
        headers[lower] = value;
      }
    });

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const rawBody = hasBody ? Buffer.from(await req.arrayBuffer()) : undefined;

    const response = await app.inject({
      method: req.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS',
      url,
      headers,
      payload: rawBody && rawBody.length > 0 ? rawBody : undefined,
    });

    const outHeaders = new Headers();
    for (const [key, val] of Object.entries(response.headers)) {
      if (val === undefined) continue;
      if (Array.isArray(val)) {
        for (const item of val) outHeaders.append(key, String(item));
      } else {
        outHeaders.set(key, String(val));
      }
    }

    return new Response(new Uint8Array(response.rawPayload), {
      status: response.statusCode,
      headers: outHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno na API serverless.';
    return Response.json({ error: message }, { status: 500 });
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const OPTIONS = handleProxy;
