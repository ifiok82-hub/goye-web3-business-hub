import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { getPiApiBase, getPiApiKeyOrNull } from '@/lib/piPlatform';
import { getPaymentById, getUserEntitlements } from '@/lib/piPaymentsStore';
import { getProductById, ProductData } from '@/lib/products';

const DOWNLOAD_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function downloadJson(data: unknown, status: number): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      ...DOWNLOAD_CORS_HEADERS,
      'Cache-Control': 'no-store',
    },
  });
}

async function verifyProductUnlocked(params: {
  product: ProductData;
  paymentId: string;
  txid: string;
  userUid: string;
}): Promise<{ unlocked: boolean; reason?: string }> {
  const { product, paymentId, txid, userUid } = params;

  if (paymentId) {
    const stored = await getPaymentById(paymentId).catch(() => null);
    if (
      stored &&
      stored.status === 'completed' &&
      stored.fulfilled &&
      stored.productId === product.id &&
      (!txid || !stored.txid || stored.txid === txid)
    ) {
      return { unlocked: true };
    }

    const apiKey = getPiApiKeyOrNull();
    if (apiKey) {
      try {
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

        if (verifyRes.ok) {
          const piPayment = await verifyRes.json().catch(() => null);
          const metaPid =
            piPayment?.metadata?.productId !== undefined
              ? Number(piPayment.metadata.productId)
              : undefined;

          const validStatus =
            Boolean(piPayment?.status?.developer_completed) &&
            !piPayment?.status?.cancelled &&
            !piPayment?.status?.user_cancelled;
          const validTxid =
            !txid ||
            (Boolean(piPayment?.transaction?.txid) && piPayment.transaction.txid === txid);
          const validAmount = Number(piPayment?.amount ?? 0) >= product.price;
          const validProduct =
            metaPid === undefined || Number.isNaN(metaPid) || metaPid === product.id;

          if (validStatus && validTxid && validAmount && validProduct) {
            return { unlocked: true };
          }
        }
      } catch {
        // Fall through to entitlements check
      }
    }
  }

  if (userUid) {
    const ents = await getUserEntitlements(userUid).catch(() => []);
    if (ents.some((e) => e.productId === product.id)) {
      return { unlocked: true };
    }
  }

  return { unlocked: false, reason: 'LOCKED' };
}

async function serveVerifiedPdf(params: {
  rawProductId: string;
  paymentId: string;
  txid: string;
  userUid: string;
}): Promise<NextResponse> {
  const { rawProductId, paymentId, txid, userUid } = params;
  const product = getProductById(rawProductId);

  if (!product) {
    console.log('DOWNLOAD', rawProductId || '(missing)', 404);
    return downloadJson({ error: `PDF MISSING FOR ${rawProductId || 'unknown'}` }, 404);
  }

  const check = await verifyProductUnlocked({ product, paymentId, txid, userUid });
  if (!check.unlocked) {
    console.log('DOWNLOAD', product.id, 403, 'LOCKED');
    return downloadJson({ error: 'LOCKED' }, 403);
  }

  const pdfPath = path.join(process.cwd(), 'public', 'downloads', product.downloadFile);
  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await fs.readFile(pdfPath);
  } catch {
    console.log('DOWNLOAD', product.id, 404, 'PDF MISSING');
    return downloadJson({ error: `PDF MISSING FOR ${product.id}` }, 404);
  }

  console.log('DOWNLOAD', product.id, 200, product.downloadFile);
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      ...DOWNLOAD_CORS_HEADERS,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${product.downloadName}"`,
      'Cache-Control': 'no-store',
    },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: DOWNLOAD_CORS_HEADERS,
  });
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawProductId = (searchParams.get('productId') || '').trim();
  const paymentId = (searchParams.get('paymentId') || '').trim();
  const txid = (searchParams.get('txid') || '').trim();
  const userUid = (searchParams.get('userUid') || '').trim();

  return serveVerifiedPdf({ rawProductId, paymentId, txid, userUid });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const rawProductId =
    body?.productId !== undefined ? String(body.productId).trim() : '';
  const paymentId = typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';
  const txid = typeof body?.txid === 'string' ? body.txid.trim() : '';
  const userUid = typeof body?.userUid === 'string' ? body.userUid.trim() : '';

  return serveVerifiedPdf({ rawProductId, paymentId, txid, userUid });
}
