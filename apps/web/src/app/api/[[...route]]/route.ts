import { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import type { Socket } from 'node:net';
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

function dispatchToFastify(
  app: FastifyApp,
  method: string,
  url: string,
  headers: Record<string, string>,
  rawBody: Buffer | undefined,
  clientIp: string
): Promise<{ statusCode: number; headers: Record<string, string | string[]>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const reqSocket = new PassThrough() as unknown as Socket;
    const sockMut = reqSocket as unknown as Record<string, unknown>;
    sockMut.remoteAddress = clientIp || '127.0.0.1';
    sockMut.encrypted = true;
    sockMut.writable = true;
    sockMut.cork = () => {};
    sockMut.uncork = () => {};
    sockMut.setTimeout = () => reqSocket;
    sockMut.setNoDelay = () => reqSocket;
    sockMut.setKeepAlive = () => reqSocket;

    const nodeReq = new IncomingMessage(reqSocket);
    nodeReq.method = method;
    nodeReq.url = url;
    nodeReq.headers = headers;

    // Lazy _read so both JSON parser AND @fastify/multipart (busboy) read cleanly without ERR_STREAM_PREMATURE_CLOSE
    let bodyFed = false;
    nodeReq._read = () => {
      if (bodyFed) return;
      bodyFed = true;
      if (rawBody && rawBody.length > 0) {
        nodeReq.push(rawBody);
      }
      nodeReq.complete = true;
      nodeReq.push(null);
    };

    const nodeRes = new ServerResponse(nodeReq);
    const chunks: Buffer[] = [];
    const capturedHeaders: Record<string, string | string[]> = {};

    const recordHeader = (k: string, v: unknown) => {
      if (v === undefined) return;
      const key = k.toLowerCase();
      if (Array.isArray(v)) capturedHeaders[key] = v.map(String);
      else capturedHeaders[key] = String(v);
    };

    const origWriteHead = nodeRes.writeHead.bind(nodeRes);
    (nodeRes as unknown as { writeHead: (...args: unknown[]) => ServerResponse }).writeHead = (
      statusCode: unknown,
      statusMessageOrHeaders?: unknown,
      maybeHeaders?: unknown
    ) => {
      if (typeof statusCode === 'number') nodeRes.statusCode = statusCode;
      const hdrs =
        typeof statusMessageOrHeaders === 'object' && statusMessageOrHeaders !== null
          ? statusMessageOrHeaders
          : typeof maybeHeaders === 'object' && maybeHeaders !== null
            ? maybeHeaders
            : null;
      if (hdrs) {
        if (Array.isArray(hdrs)) {
          for (let i = 0; i < hdrs.length; i += 2) {
            recordHeader(String(hdrs[i]), hdrs[i + 1]);
          }
        } else {
          for (const [k, v] of Object.entries(hdrs as Record<string, unknown>)) {
            recordHeader(k, v);
          }
        }
      }
      return origWriteHead(statusCode as number);
    };

    const toBuf = (chunk: unknown, encoding?: BufferEncoding): Buffer => {
      if (Buffer.isBuffer(chunk)) return chunk;
      if (chunk instanceof Uint8Array) return Buffer.from(chunk);
      return Buffer.from(String(chunk), encoding ?? 'utf8');
    };

    (nodeRes as unknown as { write: (...args: unknown[]) => boolean }).write = (
      chunk: unknown,
      encoding?: unknown,
      cb?: unknown
    ) => {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(toBuf(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8'));
      }
      if (typeof encoding === 'function') (encoding as () => void)();
      else if (typeof cb === 'function') (cb as () => void)();
      return true;
    };

    (nodeRes as unknown as { end: (...args: unknown[]) => ServerResponse }).end = (
      chunk?: unknown,
      encoding?: unknown,
      cb?: unknown
    ) => {
      if (typeof chunk === 'function') {
        (chunk as () => void)();
      } else {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(
            toBuf(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8')
          );
        }
        if (typeof encoding === 'function') (encoding as () => void)();
        else if (typeof cb === 'function') (cb as () => void)();
      }

      const outHeaders: Record<string, string | string[]> = { ...capturedHeaders };
      const rawHeaders = nodeRes.getHeaders();
      for (const [k, v] of Object.entries(rawHeaders)) {
        if (v === undefined) continue;
        const key = k.toLowerCase();
        if (Array.isArray(v)) outHeaders[key] = v.map(String);
        else outHeaders[key] = String(v);
      }

      nodeRes.emit('finish');
      resolve({
        statusCode: nodeRes.statusCode,
        headers: outHeaders,
        body: Buffer.concat(chunks),
      });
      return nodeRes;
    };

    nodeRes.on('error', reject);
    try {
      app.routing(nodeReq, nodeRes);
    } catch (err) {
      reject(err);
    }
  });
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
    if (rawBody && rawBody.length > 0) {
      headers['content-length'] = String(rawBody.length);
    }

    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp =
      forwardedFor?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      '127.0.0.1';

    const result = await dispatchToFastify(app, req.method, url, headers, rawBody, clientIp);

    const outHeaders = new Headers();
    for (const [key, val] of Object.entries(result.headers)) {
      if (Array.isArray(val)) {
        for (const item of val) outHeaders.append(key, item);
      } else {
        outHeaders.set(key, val);
      }
    }

    return new Response(new Uint8Array(result.body), {
      status: result.statusCode,
      headers: outHeaders,
    });
  } catch (err) {
    console.error('[Serverless API Error]', err);
    const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    const message = isProd
      ? 'Erro interno na API.'
      : err instanceof Error
        ? err.message
        : 'Erro interno na API serverless.';
    return Response.json({ error: message }, { status: 500 });
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const OPTIONS = handleProxy;
