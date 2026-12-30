import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ShieldCheck,
  Lock,
  Loader2,
  Phone,
  MapPin,
  ExternalLink,
  Package,
  Store,
  User,
  CreditCard,
  AlertTriangle,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useApp } from '../context/AppContext';
import type { Order, Shop } from '../types/shopconnect';
import {
  formatRelativeDate,
  formatXOF,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../utils/format';
import { buildClientLocationUrl } from './ClientLocationQrCard';
import { getOrderReceiptCode } from '../utils/orderReceipt';

interface OrderQrVerifyModalProps {
  orderId: string | null;
  onClose: () => void;
}

export function OrderQrVerifyModal({ orderId, onClose }: OrderQrVerifyModalProps) {
  const { firebaseUser, setIsAuthModalOpen } = useApp();
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [errorState, setErrorState] = useState<'auth' | 'denied' | 'not_found' | 'network' | null>(null);

  useEffect(() => {
    if (!orderId) {
      setOrder(null);
      setShop(null);
      setErrorState(null);
      return;
    }

    if (!firebaseUser) {
      setOrder(null);
      setShop(null);
      setErrorState('auth');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorState(null);
    setOrder(null);
    setShop(null);

    (async () => {
      try {
        const orderSnap = await getDoc(doc(db, 'orders', orderId));
        if (cancelled) return;
        if (!orderSnap.exists()) {
          setErrorState('not_found');
          return;
        }
        const loadedOrder = { ...(orderSnap.data() as Order), id: orderSnap.id };
        setOrder(loadedOrder);

        if (loadedOrder.shopId) {
          try {
            const shopSnap = await getDoc(doc(db, 'shops', loadedOrder.shopId));
            if (!cancelled && shopSnap.exists()) {
              setShop({ ...(shopSnap.data() as Shop), id: shopSnap.id });
            }
          } catch {
            // Optional merchant enrichment
          }
        }
      } catch (err) {
        if (cancelled) return;
        const code = (err as { code?: string })?.code || '';
        const msg = err instanceof Error ? err.message : String(err);
        if (code.includes('permission-denied') || msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
          setErrorState('denied');
        } else {
          setErrorState('network');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [orderId, firebaseUser]);

  useEffect(() => {
    if (!orderId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [orderId, onClose]);

  if (!orderId || typeof document === 'undefined') return null;

  const hasGps =
    typeof order?.deliveryLat === 'number' &&
    typeof order?.deliveryLng === 'number' &&
    Number.isFinite(order.deliveryLat) &&
    Number.isFinite(order.deliveryLng);

  const mapsUrl = order
    ? buildClientLocationUrl({
        lat: order.deliveryLat,
        lng: order.deliveryLng,
        address: order.deliveryAddress,
        city: order.deliveryCity,
      })
    : '';

  const orderStatusMeta = order
    ? ORDER_STATUS_LABELS[order.orderStatus] || { label: order.orderStatus, tone: '' }
    : null;
  const paymentStatusMeta = order
    ? PAYMENT_STATUS_LABELS[order.paymentStatus] || { label: order.paymentStatus, tone: '' }
    : null;

  const phoneHref = order?.buyerPhone ? `tel:${order.buyerPhone.replace(/[^\d+]/g, '')}` : '';
  const shopPhoneHref = shop?.phone ? `tel:${shop.phone.replace(/[^\d+]/g, '')}` : '';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vérification sécurisée de commande"
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate font-mono-num">
                Reçu {getOrderReceiptCode({ id: order?.id || orderId, receiptCode: order?.receiptCode })} · #{orderId.slice(-8)}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Vérification sécurisée par QR Code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="glass-icon-btn h-10 w-10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading && (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-emerald-600" />
              <p className="text-xs font-medium">Vérification des autorisations...</p>
            </div>
          )}

          {!loading && errorState === 'auth' && (
            <div className="py-8 text-center space-y-3">
              <Lock className="w-10 h-10 text-amber-500 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Connexion requise
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xs mx-auto">
                Connectez-vous avec le compte client, commerçant ou livreur autorisé pour consulter cette commande.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setIsAuthModalOpen(true);
                }}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                Se connecter
              </button>
            </div>
          )}

          {!loading && errorState === 'denied' && (
            <div className="py-8 text-center space-y-2.5">
              <Lock className="w-10 h-10 text-rose-500 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Accès non autorisé
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xs mx-auto">
                Les données personnelles de cette commande sont protégées. Seuls le client, le commerçant, le livreur assigné et l’administrateur peuvent les consulter.
              </p>
            </div>
          )}

          {!loading && errorState === 'not_found' && (
            <div className="py-8 text-center space-y-2.5">
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Commande introuvable
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Vérifiez l’identifiant ou scannez à nouveau le QR Code.
              </p>
            </div>
          )}

          {!loading && errorState === 'network' && (
            <div className="py-8 text-center space-y-2.5">
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Impossible de charger cette commande pour le moment. Vérifiez votre connexion.
              </p>
            </div>
          )}

          {!loading && order && (
            <>
              {/* Status summary */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <p className="text-[11px] text-slate-500">Statut commande</p>
                  <p className={`text-sm font-bold mt-0.5 ${orderStatusMeta?.tone}`}>
                    {orderStatusMeta?.label}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {formatRelativeDate(order.createdAt)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <p className="text-[11px] text-slate-500">Paiement</p>
                  <p className={`text-sm font-bold mt-0.5 ${paymentStatusMeta?.tone}`}>
                    {paymentStatusMeta?.label}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {PAYMENT_METHOD_LABELS[order.paymentMethod]?.label || order.paymentMethod}
                  </p>
                </div>
              </div>

              {/* Client */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-emerald-600" />
                  Client
                </p>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {order.buyerName}
                  </p>
                  {phoneHref && (
                    <a
                      href={phoneHref}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {order.buyerPhone}
                    </a>
                  )}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="break-words">
                    {order.deliveryAddress}, {order.deliveryCity}
                    {hasGps && order.deliveryLat !== undefined && order.deliveryLng !== undefined
                      ? ` · GPS ${order.deliveryLat.toFixed(5)}, ${order.deliveryLng.toFixed(5)}`
                      : ''}
                  </span>
                </div>
                {mapsUrl && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] w-full px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Ouvrir la position GPS sur Google Maps
                  </a>
                )}
              </div>

              {/* Items */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-emerald-600" />
                  Produits commandés ({order.items.reduce((s, it) => s + it.quantity, 0)})
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {order.items.map((item, idx) => (
                    <div key={`${item.productId}_${idx}`} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {item.title}
                        </p>
                        <p className="text-slate-500">
                          {item.quantity} × {formatXOF(item.price)}
                        </p>
                      </div>
                      <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100 shrink-0">
                        {formatXOF(item.price * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                    Total commande
                  </span>
                  <span className="text-base font-mono-num font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatXOF(order.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Merchant */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <Store className="w-3.5 h-3.5 text-emerald-600" />
                    Commerçant
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                    {shop?.name || order.shopName}
                  </p>
                  {shop?.city && (
                    <p className="text-xs text-slate-500">{shop.city}</p>
                  )}
                </div>
                {shopPhoneHref && (
                  <a
                    href={shopPhoneHref}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5 text-emerald-600" />
                    {shop?.phone}
                  </a>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
