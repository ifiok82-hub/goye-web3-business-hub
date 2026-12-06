'use client';

import React, { useState, useEffect } from 'react';
import { Lock, CheckCircle2, Receipt, AlertCircle, Download } from 'lucide-react';
import { ProductData } from '../lib/products';
import { API_BASE, handleIncompletePayment, initPiSdk } from '../lib/piClient';

const DOWNLOAD_ORIGIN = 'https://goye-web3-business-hub.vercel.app';

interface PaymentReceipt {
  receiptId: string;
  status: 'PAID';
  paymentId: string;
  txid: string;
  productId: number | null;
  productName: string;
  amount: number;
  network: string;
  paidAt: string;
}

export default function ProductCardWithImage({
  product,
  serverUnlocked = false,
}: {
  product: ProductData;
  serverUnlocked?: boolean;
}) {
  const [purchased, setPurchased] = useState(serverUnlocked);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [showContent, setShowContent] = useState(false);

  useEffect(() => {
    setPurchased(serverUnlocked);
    if (typeof window === 'undefined') return;
    try {
      const savedReceipt = window.localStorage.getItem(`goye_receipt_${product.id}`);
      if (savedReceipt) {
        const parsedReceipt = JSON.parse(savedReceipt) as PaymentReceipt;
        if (parsedReceipt?.status === 'PAID' && parsedReceipt?.txid) {
          setReceipt(parsedReceipt);
        }
      }
    } catch {
      // Ignore restricted storage
    }
  }, [product.id, serverUnlocked]);

  async function handleBuy(targetProduct: ProductData) {
    if (loading || purchased) return;
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg('Initializing Pi SDK...');

    let Pi: any;
    try {
      Pi = await initPiSdk();
    } catch {
      setLoading(false);
      setStatusMsg(null);
      setErrorMsg('Pi SDK not initialized. Close Pi Browser and reopen pinet link.');
      return;
    }

    // STEP 1 — Authenticate with username + payments scope (also recovers any incomplete payment)
    setStatusMsg('Requesting Pi authentication & payments permission...');
    try {
      const auth = await Pi.authenticate(['username', 'payments'], handleIncompletePayment);
      const accessToken = auth?.accessToken;
      if (!accessToken || typeof accessToken !== 'string') {
        throw new Error('Pi authentication did not return a valid access token.');
      }

      const authRes = await fetch(`${API_BASE}/auth/pi`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken,
          user: auth?.user
            ? { uid: auth.user.uid, username: auth.user.username }
            : undefined,
        }),
      });
      const authData = await authRes.json().catch(() => ({}));
      if (!authRes.ok || !authData?.authenticated || !authData?.user?.username) {
        throw new Error(
          typeof authData?.error === 'string' && authData.error
            ? authData.error
            : `Pi authentication verification failed (${authRes.status}).`
        );
      }

      try {
        window.sessionStorage?.setItem('pi_user_uid', String(authData.user.uid));
      } catch {
        // Ignore restricted storage
      }
      window.dispatchEvent(
        new CustomEvent('goye:auth-updated', {
          detail: {
            uid: String(authData.user.uid),
            username: String(authData.user.username),
          },
        })
      );
    } catch (authErr: unknown) {
      const msg =
        authErr instanceof Error && authErr.message
          ? authErr.message
          : 'Please tap Allow when Pi asks for username & payments permission.';
      setLoading(false);
      setStatusMsg(null);
      setErrorMsg(msg);
      return;
    }

    // STEP 2 — Create Pi payment and return fetch Promises for server approval + completion
    let serverError: string | null = null;
    try {
      setStatusMsg('Opening Pi Wallet...');

      await Pi.createPayment(
        {
          amount: targetProduct.price,
          memo: targetProduct.memo || targetProduct.name,
          metadata: { productId: targetProduct.id },
        },
        {
          onReadyForServerApproval: (paymentId: string) => {
            const approvePromise = fetch(`${API_BASE}/pi/approve`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paymentId }),
            })
              .then(async (r) => {
                const data = await r.json().catch(() => ({}));
                if (!r.ok || !data?.approved) {
                  const errDetail =
                    typeof data?.error === 'string' && data.error
                      ? data.error
                      : `Server approval failed (HTTP ${r.status})`;
                  serverError = errDetail;
                  setStatusMsg(null);
                  setErrorMsg(errDetail);
                  setLoading(false);
                  throw new Error(errDetail);
                }
                setStatusMsg('Waiting for wallet confirmation...');
              })
              .catch((err: unknown) => {
                const msg =
                  err instanceof Error && err.message
                    ? err.message
                    : 'Network error calling /api/pi/approve';
                if (!serverError) serverError = msg;
                setStatusMsg(null);
                setErrorMsg(serverError);
                setLoading(false);
                throw err;
              });
            setStatusMsg('Approving payment on server...');
            return approvePromise;
          },
          onReadyForServerCompletion: (paymentId: string, txid: string) => {
            const completePromise = fetch(`${API_BASE}/pi/complete`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paymentId, txid, productId: targetProduct.id }),
            })
              .then(async (r) => {
                const data = await r.json().catch(() => ({}));
                const isConfirmedPaid =
                  r.ok &&
                  data?.completed === true &&
                  data?.fulfilled === true &&
                  data?.status === 'PAID' &&
                  Boolean(data?.txid);

                if (!isConfirmedPaid) {
                  const errDetail =
                    typeof data?.error === 'string' && data.error
                      ? data.error
                      : `Server completion failed (HTTP ${r.status})`;
                  serverError = errDetail;
                  setStatusMsg(null);
                  setErrorMsg(errDetail);
                  setLoading(false);
                  throw new Error(errDetail);
                }

                const confirmedReceipt: PaymentReceipt =
                  data?.receipt && data.receipt.status === 'PAID'
                    ? data.receipt
                    : {
                        receiptId: `RCP-${paymentId.slice(0, 8).toUpperCase()}`,
                        status: 'PAID',
                        paymentId,
                        txid: String(data.txid || txid),
                        productId: targetProduct.id,
                        productName: targetProduct.name,
                        amount: targetProduct.price,
                        network: 'testnet',
                        paidAt: new Date().toISOString(),
                      };

                try {
                  const saved = window.localStorage.getItem('purchased_products');
                  const arr = saved ? JSON.parse(saved) : [];
                  if (Array.isArray(arr) && !arr.includes(targetProduct.id)) {
                    arr.push(targetProduct.id);
                    window.localStorage.setItem('purchased_products', JSON.stringify(arr));
                  }
                  window.localStorage.setItem(
                    `goye_receipt_${targetProduct.id}`,
                    JSON.stringify(confirmedReceipt)
                  );
                } catch {
                  // Ignore restricted storage
                }

                window.dispatchEvent(
                  new CustomEvent('goye:entitlements-updated', {
                    detail: { productId: targetProduct.id },
                  })
                );

                setReceipt(confirmedReceipt);
                setPurchased(true);
                setErrorMsg(null);
                setStatusMsg(`PAID • TX: ${String(data.txid || txid).slice(0, 12)}...`);
                setLoading(false);
              })
              .catch((err: unknown) => {
                const msg =
                  err instanceof Error && err.message
                    ? err.message
                    : 'Network error calling /api/pi/complete';
                if (!serverError) serverError = msg;
                setStatusMsg(null);
                setErrorMsg(serverError);
                setLoading(false);
                throw err;
              });
            setStatusMsg('Verifying transaction & completing payment...');
            return completePromise;
          },
          onCancel: (paymentId: string) => {
            setLoading(false);
            setStatusMsg(null);
            setErrorMsg(serverError || 'Payment cancelled. No funds were moved.');
            return fetch(`${API_BASE}/pi/cancel`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paymentId }),
            }).catch(() => undefined);
          },
          onError: (error: unknown, pendingPayment?: unknown) => {
            if (
              pendingPayment &&
              typeof pendingPayment === 'object' &&
              'identifier' in pendingPayment
            ) {
              setStatusMsg('Clearing unfinished previous payment...');
              handleIncompletePayment(pendingPayment)
                .then((res) => {
                  setLoading(false);
                  setStatusMsg(null);
                  setErrorMsg(
                    res?.status === 'completed'
                      ? 'Previous payment completed — refreshing access.'
                      : 'Cleared unfinished previous payment. Please tap Buy again.'
                  );
                })
                .catch(() => {
                  setLoading(false);
                  setStatusMsg(null);
                  setErrorMsg('A previous pending payment needs clearing. Please retry.');
                });
              return;
            }
            const msg =
              error instanceof Error
                ? error.message
                : typeof (error as any)?.message === 'string'
                  ? (error as any).message
                  : 'Pi payment error occurred.';
            setLoading(false);
            setStatusMsg(null);
            setErrorMsg(serverError || msg);
          },
        }
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Payment did not complete.';
      setLoading(false);
      setStatusMsg(null);
      setErrorMsg(serverError || msg);
    }
  }

  async function handleDownload(productId: string | number, fileName: string) {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);

    try {
      let activeReceipt = receipt;
      if (!activeReceipt && typeof window !== 'undefined') {
        try {
          const savedReceipt = window.localStorage.getItem(`goye_receipt_${productId}`);
          if (savedReceipt) {
            activeReceipt = JSON.parse(savedReceipt) as PaymentReceipt;
          }
        } catch {
          // Ignore restricted storage
        }
      }

      const params = new URLSearchParams({ productId: String(productId) });
      if (activeReceipt?.paymentId) params.set('paymentId', activeReceipt.paymentId);
      if (activeReceipt?.txid) params.set('txid', activeReceipt.txid);
      if (typeof window !== 'undefined') {
        try {
          const uid = window.sessionStorage?.getItem('pi_user_uid');
          if (uid) params.set('userUid', uid);
        } catch {
          // Ignore restricted storage
        }
      }

      console.log('DOWNLOAD START', productId);
      const res = await fetch(`${DOWNLOAD_ORIGIN}/api/download?${params.toString()}`, {
        method: 'GET',
      });
      console.log('DOWNLOAD FETCH', res.status);

      if (!res.ok) {
        setDownloadError('Download failed: tap again');
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      console.log('DOWNLOAD DONE', productId);
    } catch (e: any) {
      console.log('DOWNLOAD ERROR', e?.message);
      setDownloadError('Download failed: tap again');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="bg-[#0E162B] border border-slate-700/70 rounded-2xl p-6 hover:border-[#D4AF37]/50 transition-all flex flex-col justify-between gap-5 shadow-xl text-left">
      <div className="space-y-4">
        <div className="aspect-video w-full overflow-hidden rounded-2xl bg-[#070C1A] border border-slate-800">
          <img
            src={product.image}
            alt={product.name}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-white text-lg leading-snug">{product.name}</h3>
            {purchased ? (
              <span className="shrink-0 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-bold font-mono">
                PAID • {product.price} π
              </span>
            ) : (
              <span className="shrink-0 px-2.5 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/30 text-[#F5D061] text-xs font-bold font-mono">
                {product.price} π
              </span>
            )}
          </div>
          <p className="text-slate-300 text-sm leading-relaxed line-clamp-2">{product.desc}</p>
        </div>
      </div>

      {!purchased ? (
        <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
          <div className="flex items-center gap-2 text-slate-400 text-xs">
            <Lock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
            <span>Module locked — unlock after confirmed Pi payment</span>
          </div>
          <button
            type="button"
            onClick={() => handleBuy(product)}
            disabled={loading}
            className="w-full bg-[#D4AF37] hover:bg-[#e5c14b] disabled:opacity-50 text-[#0A1128] py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Processing...' : `Buy with ${product.price} Pi`}</span>
          </button>
          {statusMsg ? (
            <p className="text-xs text-amber-300 text-center break-words">{statusMsg}</p>
          ) : null}
          {errorMsg ? (
            <p className="text-xs text-red-300 text-center break-words inline-flex items-center justify-center gap-1 w-full">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setShowContent((prev) => !prev)}
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-xl font-bold text-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{showContent ? 'Hide Unlocked Module' : 'Access Product Content'}</span>
          </button>

          {showContent ? (
            <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/30 text-xs text-emerald-100 space-y-2.5">
              <div className="font-semibold text-emerald-300">
                Access Granted: {product.name}
              </div>
              <div className="text-slate-300">
                Memo: <span className="font-mono">{product.memo}</span>
              </div>
              {receipt ? (
                <div className="pt-1.5 border-t border-emerald-500/20 text-[11px] font-mono text-emerald-200 space-y-0.5 break-all">
                  <div className="inline-flex items-center gap-1 text-emerald-300">
                    <Receipt className="w-3 h-3" />
                    <span>
                      Receipt {receipt.receiptId} ({receipt.status})
                    </span>
                  </div>
                  <div>TXID: {receipt.txid}</div>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => handleDownload(product.id, product.downloadName)}
                disabled={downloading}
                className="w-full bg-[#D4AF37] hover:bg-[#e5c14b] disabled:opacity-50 text-[#0A1128] py-2.5 px-3 rounded-lg font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloading ? 'Downloading...' : 'Download Module PDF'}</span>
              </button>
              {downloadError ? (
                <p className="text-xs text-red-400 font-semibold text-center break-words">
                  {downloadError}
                </p>
              ) : null}
            </div>
          ) : statusMsg ? (
            <p className="text-xs text-emerald-300 text-center break-words">{statusMsg}</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
