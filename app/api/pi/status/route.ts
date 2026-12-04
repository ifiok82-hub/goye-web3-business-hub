import { NextRequest } from 'next/server';
import { corsOptionsResponse, jsonWithCors } from '@/lib/cors';
import {
  getPiApiBase,
  getPiApiKeyOrNull,
  getPiApiKeyStatus,
  isPiSandboxServer,
} from '@/lib/piPlatform';

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  const piApiKeyStatus = getPiApiKeyStatus();
  const sandbox = isPiSandboxServer();
  const piApiBase = getPiApiBase();
  const verifyKey = req.nextUrl.searchParams.get('verifyKey') === '1';

  let keyLiveCheck: string | undefined;
  if (verifyKey) {
    const apiKey = getPiApiKeyOrNull();
    if (!apiKey) {
      keyLiveCheck = 'MISSING_KEY';
    } else {
      try {
        const probeRes = await fetch(`${piApiBase}/v2/payments/goye-key-probe`, {
          method: 'GET',
          headers: { Authorization: `Key ${apiKey}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        });
        if (probeRes.status === 401 || probeRes.status === 403) {
          keyLiveCheck = `REJECTED (${probeRes.status} from ${piApiBase})`;
        } else if (probeRes.status === 404 || probeRes.ok) {
          keyLiveCheck = `ACCEPTED (Key valid on ${piApiBase})`;
        } else {
          keyLiveCheck = `HTTP ${probeRes.status} from ${piApiBase}`;
        }
      } catch (err: any) {
        keyLiveCheck = `NETWORK_ERROR (${err?.message || 'timeout'})`;
      }
    }
  }

  return jsonWithCors(
    req,
    {
      piApiKeyConfigured: piApiKeyStatus === 'CONFIGURED',
      piApiKeyStatus,
      ...(keyLiveCheck ? { keyLiveCheck } : {}),
      sandbox,
      network: sandbox ? 'testnet' : 'mainnet',
      piApiBase,
      routes: {
        auth: '/api/auth/pi',
        approve: '/api/pi/approve',
        complete: '/api/pi/complete',
        cancel: '/api/pi/cancel',
        incomplete: '/api/pi/incomplete',
        download: '/api/download',
      },
    },
    { status: 200 }
  );
}
