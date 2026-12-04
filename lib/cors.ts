import { NextResponse } from 'next/server';

export function resolveCorsOrigin(req: Request): string {
  const origin = req.headers.get('origin');
  if (!origin) return '*';

  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'goye-web3-business-hub.vercel.app' ||
      host.endsWith('.vercel.app') ||
      host === 'goyewebbusinessh3792.pinet.com' ||
      host.endsWith('.pinet.com') ||
      host.endsWith('.minepi.com') ||
      host.endsWith('.piappengine.com') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return origin;
    }
  } catch {
    return '*';
  }

  return '*';
}

export function buildCorsHeaders(req: Request): Record<string, string> {
  const allowedOrigin = resolveCorsOrigin(req);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };

  if (allowedOrigin !== '*') {
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

export function corsOptionsResponse(req: Request): NextResponse {
  return new NextResponse(null, {
    status: 200,
    headers: buildCorsHeaders(req),
  });
}

export function jsonWithCors(
  req: Request,
  body: unknown,
  init?: ResponseInit
): NextResponse {
  const mergedHeaders = new Headers(init?.headers);
  const cors = buildCorsHeaders(req);
  for (const [k, v] of Object.entries(cors)) {
    mergedHeaders.set(k, v);
  }
  return NextResponse.json(body, {
    ...init,
    headers: mergedHeaders,
  });
}
