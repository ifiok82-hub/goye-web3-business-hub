import { corsOptionsResponse, jsonWithCors } from '@/lib/cors';
import { getPiApiBase, getPiApiKeyOrNull, isPiSandboxServer } from '@/lib/piPlatform';
import { markPaymentCompletedAndFulfill } from '@/lib/piPaymentsStore';
import { getProductById } from '@/lib/products';

export async function OPTIONS(req: Request) {
  return corsOptionsResponse(req);
}

export async function GET(req: Request) {
  return jsonWithCors(
    req,
    { route: '/api/pi/complete', available: true },
    { status: 200 }
  );
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin') || 'direct';

  try {
    const body = await req.json().catch(() => ({}));
    const rawId = body?.paymentId || body?.payment_id;
    const paymentId = typeof rawId === 'string' ? rawId.trim() : '';
    const txid = typeof body?.txid === 'string' ? body.txid.trim() : '';

    if (!paymentId) {
      return jsonWithCors(req, { error: 'no paymentId' }, { status: 400 });
    }
    if (!txid) {
      return jsonWithCors(req, { error: 'no txid' }, { status: 400 });
    }

    const apiKey = getPiApiKeyOrNull();
    const piApiBase = getPiApiBase();
    const completeUrl = `${piApiBase}/v2/payments/${encodeURIComponent(paymentId)}/complete`;
    console.log('COMPLETE START', {
      paymentId,
      txid,
      origin,
      completeUrl,
      keyConfigured: Boolean(apiKey),
    });

    if (!apiKey) {
      console.error('PI_API_KEY MISSING IN VERCEL');
      return jsonWithCors(
        req,
        { error: 'PI_API_KEY MISSING IN VERCEL' },
        { status: 500 }
      );
    }

    const res = await fetch(completeUrl, {
      method: 'POST',
      headers: {
        Authorization: `Key ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ txid }),
      cache: 'no-store',
      signal: AbortSignal.timeout(7500),
    });

    const data = await res.text();
    console.log('COMPLETE RESULT', { paymentId, origin, status: res.status, body: data });

    let parsed: any = {};
    try {
      parsed = data ? JSON.parse(data) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const lower = data.toLowerCase();
      if (lower.includes('already_completed') || lower.includes('already completed')) {
        const getRes = await fetch(
          `${piApiBase}/v2/payments/${encodeURIComponent(paymentId)}`,
          {
            method: 'GET',
            headers: { Authorization: `Key ${apiKey}` },
            cache: 'no-store',
            signal: AbortSignal.timeout(6000),
          }
        ).catch(() => null);
        if (!getRes?.ok) {
          return jsonWithCors(
            req,
            {
              error: parsed?.message || parsed?.error || data || `Complete failed (${res.status})`,
              piStatus: res.status,
            },
            { status: res.status >= 400 && res.status < 600 ? res.status : 502 }
          );
        }
        parsed = await getRes.json().catch(() => ({}));
        if (!parsed?.status?.developer_completed) {
          return jsonWithCors(
            req,
            { error: 'Pi Platform has not confirmed payment completion.' },
            { status: 409 }
          );
        }
      } else {
        const errorMessage =
          parsed?.message || parsed?.error || data || `Complete failed (${res.status})`;
        return jsonWithCors(
          req,
          { error: errorMessage, piStatus: res.status, details: parsed || data },
          { status: res.status >= 400 && res.status < 600 ? res.status : 502 }
        );
      }
    }

    const serverTxid =
      typeof parsed?.transaction?.txid === 'string' && parsed.transaction.txid
        ? parsed.transaction.txid
        : txid;

    if (parsed?.transaction?.txid && parsed.transaction.txid !== txid) {
      return jsonWithCors(
        req,
        { error: 'txid mismatches verified Pi Platform payment transaction.' },
        { status: 400 }
      );
    }

    const rawProductId =
      parsed?.metadata?.productId !== undefined ? parsed.metadata.productId : body?.productId;
    const productId = rawProductId !== undefined ? Number(rawProductId) : undefined;
    const product = productId && !Number.isNaN(productId) ? getProductById(productId) : undefined;
    const amount = Number(parsed?.amount ?? product?.price ?? 0);
    if (product && typeof parsed?.amount === 'number' && Number(parsed.amount) < product.price) {
      return jsonWithCors(
        req,
        { error: `Payment amount mismatch: expected ${product.price} Pi, got ${parsed.amount} Pi.` },
        { status: 400 }
      );
    }
    const userUid = typeof parsed?.user_uid === 'string' ? parsed.user_uid : 'verified_pioneer';
    const paidAt = new Date().toISOString();

    if (product) {
      await markPaymentCompletedAndFulfill({
        paymentId,
        txid: serverTxid,
        productId: product.id,
        userUid,
        amount: product.price,
        direction: String(parsed?.direction || 'user_to_app'),
      }).catch(() => undefined);
    }

    const receipt = {
      receiptId: `RCP-${paymentId.slice(0, 8).toUpperCase()}`,
      status: 'PAID',
      paymentId,
      txid: serverTxid,
      productId: product?.id ?? productId ?? null,
      productName: product?.name ?? (parsed?.memo || 'GOYE Module'),
      amount,
      network: isPiSandboxServer() ? 'testnet' : 'mainnet',
      paidAt,
    };

    return jsonWithCors(req, {
      success: true,
      completed: true,
      fulfilled: true,
      status: 'PAID',
      paymentId,
      txid: serverTxid,
      ...(product ? { productId: product.id } : productId ? { productId } : {}),
      receipt,
    });
  } catch (e: any) {
    console.log('COMPLETE ERROR', e?.message);
    return jsonWithCors(req, { error: e?.message || 'Complete error' }, { status: 500 });
  }
}
