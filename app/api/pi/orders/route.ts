import { NextRequest } from 'next/server';
import { corsOptionsResponse, jsonWithCors } from '@/lib/cors';
import {
  createServerOrder,
  getOrderById,
  getUserEntitlements,
} from '@/lib/piPaymentsStore';
import { getProductById } from '@/lib/products';

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const orderId = searchParams.get('orderId');
    const userUid = searchParams.get('userUid');

    if (orderId) {
      const order = await getOrderById(orderId);
      if (!order) {
        return jsonWithCors(req, { error: 'Order not found' }, { status: 404 });
      }
      return jsonWithCors(req, { order });
    }

    const entitlements = await getUserEntitlements(userUid);
    return jsonWithCors(req, { entitlements });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load orders';
    return jsonWithCors(req, { error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const productId = body?.productId;
    const userUid = typeof body?.userUid === 'string' ? body.userUid.trim() : null;

    const product = getProductById(productId);
    if (!product) {
      return jsonWithCors(req, { error: 'Invalid productId' }, { status: 400 });
    }

    const order = await createServerOrder({
      productId: product.id,
      userUid,
    });

    return jsonWithCors(req, {
      orderId: order.orderId,
      productId: product.id,
      amount: order.expectedAmount,
      memo: order.expectedMemo,
      metadata: {
        orderId: order.orderId,
        productId: product.id,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create order';
    return jsonWithCors(req, { error: message }, { status: 500 });
  }
}
