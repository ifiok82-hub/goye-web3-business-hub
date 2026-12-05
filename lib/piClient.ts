export const API_BASE = 'https://goye-web3-business-hub.vercel.app/api';

declare global {
  interface Window {
    Pi?: any;
  }
}

export function hasPiSdk(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).Pi);
}

export function isPiSandboxClient(): boolean {
  return process.env.NEXT_PUBLIC_PI_SANDBOX !== 'false';
}

export function isAppStudioOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const ref = typeof document !== 'undefined' ? document.referrer || '' : '';
  const host = window.location.hostname || '';
  return /app-studio\.minepi\.com|appstudio\.minepi\.com|piappengine\.com/i.test(
    `${host} ${ref}`
  );
}

let piInitPromise: Promise<any> | null = null;

export async function initPiSdk(): Promise<any> {
  if (typeof window === 'undefined') {
    throw new Error('Pi SDK not loaded. Open in Pi Browser.');
  }
  if (piInitPromise) return piInitPromise;

  piInitPromise = (async () => {
    try {
      // Wait up to 10s for window.Pi to appear (pinet loads slower)
      for (let i = 0; i < 50; i++) {
        if ((window as any).Pi) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const Pi = (window as any).Pi;
      if (!Pi) {
        console.log('PI SDK MISSING');
        throw new Error('Pi SDK not loaded. Open in Pi Browser.');
      }
      console.log('PI INIT ON', window.location.hostname);
      // MUST init on BOTH vercel.app AND pinet.com — DO NOT block pinet hostname
      Pi.init({ version: '2.0', sandbox: true });
      console.log('PI INIT DONE', window.location.hostname);
      return Pi;
    } catch (err) {
      piInitPromise = null;
      throw err;
    }
  })();

  return piInitPromise;
}

export interface IncompleteRecoveryResult {
  success?: boolean;
  fulfilled?: boolean;
  status?: string;
  paymentId?: string;
  productId?: number;
  txid?: string;
  error?: string;
}

export async function handleIncompletePayment(
  payment: any
): Promise<IncompleteRecoveryResult> {
  const paymentId = payment?.identifier;
  if (!paymentId) return { success: false, error: 'Missing incomplete payment identifier' };

  console.log('[Pi] Incomplete payment found:', paymentId);

  try {
    const res = await fetch(`${API_BASE}/pi/incomplete`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentId,
        txid: payment?.transaction?.txid,
        payment,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as IncompleteRecoveryResult;
    console.log('[Pi] Incomplete payment resolved:', res.status, data);
    if (
      res.ok &&
      (data?.success || data?.fulfilled) &&
      data?.status === 'completed' &&
      data?.productId &&
      typeof window !== 'undefined'
    ) {
      try {
        const saved = window.localStorage.getItem('purchased_products');
        const arr = saved ? JSON.parse(saved) : [];
        if (Array.isArray(arr) && !arr.includes(data.productId)) {
          arr.push(data.productId);
          window.localStorage.setItem('purchased_products', JSON.stringify(arr));
        }
      } catch {
        // Ignore restricted storage
      }
      window.dispatchEvent(
        new CustomEvent('goye:entitlements-updated', { detail: { productId: data.productId } })
      );
    }
    return data;
  } catch (err: any) {
    console.warn('[Pi] Incomplete payment recovery failed:', err?.message || err);
    return { success: false, error: err?.message || 'Incomplete payment recovery failed' };
  }
}
