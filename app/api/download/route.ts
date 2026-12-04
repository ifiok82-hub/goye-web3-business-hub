import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { buildCorsHeaders, corsOptionsResponse, jsonWithCors } from '@/lib/cors';
import { getPiApiBase, getPiApiKeyOrNull } from '@/lib/piPlatform';
import { getProductById } from '@/lib/products';

export async function OPTIONS(req: Request) {
  return corsOptionsResponse(req);
}

export async function GET(req: Request) {
  return jsonWithCors(
    req,
    {
      error: 'Direct access to /downloads is forbidden (403). Complete verified Pi payment first.',
    },
    {
      status: 403,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const paymentId = typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';
    const txid = typeof body?.txid === 'string' ? body.txid.trim() : '';
    const product = getProductById(body?.productId);

    if (!paymentId || !txid || !product) {
      return jsonWithCors(
        req,
        { error: 'paymentId, txid, and valid productId are required to download.' },
        { status: 400 }
      );
    }

    const apiKey = getPiApiKeyOrNull();
    if (!apiKey) {
      return jsonWithCors(
        req,
        { error: 'PI_API_KEY MISSING IN VERCEL' },
        { status: 500 }
      );
    }

    const piApiBase = getPiApiBase();
    const verifyRes = await fetch(
      `${piApiBase}/v2/payments/${encodeURIComponent(paymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      }
    );

    if (!verifyRes.ok) {
      const errText = await verifyRes.text().catch(() => '');
      return jsonWithCors(
        req,
        { error: errText || `Unable to verify payment ${paymentId} with Pi Platform.` },
        { status: 403 }
      );
    }

    const piPayment = await verifyRes.json().catch(() => null);
    if (!piPayment) {
      return jsonWithCors(req, { error: 'Invalid Pi payment record.' }, { status: 403 });
    }

    if (piPayment.status?.cancelled || piPayment.status?.user_cancelled) {
      return jsonWithCors(req, { error: 'Cancelled payment cannot unlock download.' }, { status: 403 });
    }

    if (!piPayment.status?.developer_completed) {
      return jsonWithCors(
        req,
        { error: 'Payment is not marked developer_completed by Pi Platform yet.' },
        { status: 403 }
      );
    }

    if (!piPayment.transaction?.txid || piPayment.transaction.txid !== txid) {
      return jsonWithCors(
        req,
        { error: 'Transaction txid does not match Pi Platform record.' },
        { status: 403 }
      );
    }

    if (Number(piPayment.amount) < product.price) {
      return jsonWithCors(
        req,
        { error: `Paid amount (${piPayment.amount}) is below product price (${product.price}).` },
        { status: 403 }
      );
    }

    const metaProductId =
      piPayment?.metadata?.productId !== undefined
        ? Number(piPayment.metadata.productId)
        : undefined;
    if (metaProductId !== undefined && !Number.isNaN(metaProductId) && metaProductId !== product.id) {
      return jsonWithCors(
        req,
        { error: 'Payment was completed for a different productId.' },
        { status: 403 }
      );
    }

    const pdfPath = path.join(process.cwd(), 'public', 'downloads', `product-${product.id}.pdf`);
    const pdfBuffer = await fs.readFile(pdfPath);

    const headers = new Headers(buildCorsHeaders(req));
    headers.set('Content-Type', 'application/pdf');
    headers.set(
      'Content-Disposition',
      `attachment; filename="goye-product-${product.id}.pdf"`
    );
    headers.set('Cache-Control', 'no-store');

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers,
    });
  } catch (err: any) {
    return jsonWithCors(
      req,
      { error: err?.message || 'Failed to serve protected module PDF.' },
      { status: 500 }
    );
  }
}
