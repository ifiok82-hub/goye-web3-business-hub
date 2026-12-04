import { corsOptionsResponse, jsonWithCors } from '@/lib/cors';
import { getPiApiBase, getPiApiKeyOrNull } from '@/lib/piPlatform';

export async function OPTIONS(req: Request) {
  return corsOptionsResponse(req);
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin') || 'direct';

  try {
    const body = await req.json().catch(() => ({}));
    const rawId = body?.paymentId || body?.payment_id;
    const paymentId = typeof rawId === 'string' ? rawId.trim() : '';

    if (!paymentId) {
      return jsonWithCors(req, { error: 'no paymentId' }, { status: 400 });
    }

    const apiKey = getPiApiKeyOrNull();
    console.log('CANCEL START', paymentId, 'KEY EXISTS?', Boolean(apiKey), 'ORIGIN:', origin);

    if (!apiKey) {
      console.log('PI_API_KEY MISSING IN VERCEL');
      return jsonWithCors(req, { error: 'PI_API_KEY MISSING IN VERCEL' }, { status: 500 });
    }

    const piApiBase = getPiApiBase();
    const res = await fetch(
      `${piApiBase}/v2/payments/${encodeURIComponent(paymentId)}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
        cache: 'no-store',
        signal: AbortSignal.timeout(7000),
      }
    );

    const data = await res.text();
    console.log('CANCEL RESULT', res.status, data);

    if (!res.ok && res.status !== 400 && res.status !== 404) {
      return jsonWithCors(req, { error: data }, { status: 500 });
    }
    return jsonWithCors(req, { success: true, cancelled: true, paymentId });
  } catch (e: any) {
    console.log('CANCEL ERROR', e?.message);
    return jsonWithCors(req, { error: e?.message || 'Cancel error' }, { status: 500 });
  }
}
