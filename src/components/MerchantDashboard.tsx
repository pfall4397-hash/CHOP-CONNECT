import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Store, TrendingUp, Package, Truck, QrCode, MapPin, CreditCard, Search, Trash2, X, Power, Phone, ExternalLink, User, ArrowLeft, ArrowRight, Lock, Unlock, Clock } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { Order, OrderStatus } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_PRODUCT_PLACEHOLDER,
  formatRelativeDate,
  formatXOF,
  getApiUrl,
  getFriendlyErrorMessage,
  hasApiBackend,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import { buildSecureOrderQrUrl, extractOrderIdFromQrInput } from '../utils/orderQr';
import { getOrderReceiptCode } from '../utils/orderReceipt';
import { computeVideoUnlockStatus } from '../utils/videoUnlock';
import {
  computeVideoCooldownStatus,
  formatRemainingDuration,
} from '../utils/videoCooldown';
import { buildClientLocationUrl } from './ClientLocationQrCard';
import { OrderQrVerifyModal } from './OrderQrVerifyModal';
import { WaveProgressRing } from './WaveProgressRing';

export function MerchantDashboard({
  section = 'all',
}: {
  section?: 'all' | 'overview' | 'orders';
} = {}) {
  const {
    myShop,
    products,
    orders,
    hasMoreOrders,
    loadingMoreOrders,
    loadMoreOrders,
    firebaseUser,
    userProfile,
    isAdmin,
    canPublish,
    effectiveCommissionRate,
    freeLaunchMode,
    merchantSubscription,
    openSubscriptionTab,
    notifyToast,
    setActiveTab,
  } = useApp();

  const [togglingOpen, setTogglingOpen] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [qrModalOrderId, setQrModalOrderId] = useState<string | null>(null);
  const [qrLookupInput, setQrLookupInput] = useState('');
  const [showQrLookup, setShowQrLookup] = useState(false);
  const [bulkCourierUid, setBulkCourierUid] = useState('');
  const [assigningAllCouriers, setAssigningAllCouriers] = useState(false);
  const [verifiedOrderId, setVerifiedOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [serverLastVideoMs, setServerLastVideoMs] = useState<number | null>(null);
  const [cooldownNowMs, setCooldownNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!firebaseUser || isAdmin || !hasApiBackend()) {
      setServerLastVideoMs(null);
      return;
    }
    let cancelled = false;
    firebaseUser
      .getIdToken()
      .then((token) =>
        fetch(getApiUrl('/api/publish/video-status'), {
          headers: { Authorization: `Bearer ${token}` },
        }),
      )
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: { lastPublishedAtMs?: number | null } | null) => {
        if (!cancelled && data && typeof data.lastPublishedAtMs === 'number' && Number.isFinite(data.lastPublishedAtMs)) {
          setServerLastVideoMs(data.lastPublishedAtMs);
        }
      })
      .catch(() => {
        // Firestore rules + client cooldown remain active even if API probe fails
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, isAdmin, products.length]);

  const videoCooldown = useMemo(
    () =>
      computeVideoCooldownStatus({
        products,
        ownerId: firebaseUser?.uid,
        lastVideoPublishedAt: userProfile?.lastVideoPublishedAt,
        serverLastVideoMs,
        isAdmin,
        nowMs: cooldownNowMs,
      }),
    [products, firebaseUser?.uid, userProfile?.lastVideoPublishedAt, serverLastVideoMs, isAdmin, cooldownNowMs],
  );

  useEffect(() => {
    if (videoCooldown.canPublish) return;
    const id = window.setInterval(() => setCooldownNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [videoCooldown.canPublish]);

  const videoUnlock = useMemo(
    () =>
      computeVideoUnlockStatus({
        orders,
        products,
        shopId: myShop?.id,
        ownerId: firebaseUser?.uid,
        isAdmin,
      }),
    [orders, products, myShop?.id, firebaseUser?.uid, isAdmin],
  );

  useEffect(() => {
    if (!myShop?.id) {
      setBulkCourierUid('');
      return;
    }
    try {
      const saved = window.localStorage.getItem(`shopconnect_bulk_courier_${myShop.id}`);
      setBulkCourierUid(saved || '');
    } catch {
      setBulkCourierUid('');
    }
  }, [myShop?.id]);

  const myProducts = useMemo(() => {
    if (!myShop || !firebaseUser) return [];
    return products.filter((p) => p.shopId === myShop.id && p.ownerId === firebaseUser.uid);
  }, [products, myShop, firebaseUser]);

  const myOrders = useMemo(() => {
    if (!myShop || !firebaseUser) return [];
    return orders.filter((o) => o.shopId === myShop.id && o.shopOwnerId === firebaseUser.uid);
  }, [orders, myShop, firebaseUser]);

  const visibleOrders = useMemo(
    () => myOrders.filter((o) => !o.hiddenByMerchant),
    [myOrders],
  );

  const stats = useMemo(() => {
    const validOrders = myOrders.filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded');
    const grossRevenue = validOrders.reduce((s, o) => s + o.totalAmount, 0);
    const totalCommission = validOrders.reduce((s, o) => s + (typeof o.commissionAmount === 'number' ? o.commissionAmount : Math.round(o.subtotal * effectiveCommissionRate)), 0);
    const netRevenue = Math.max(0, grossRevenue - totalCommission);
    const availableStock = myProducts.reduce((s, p) => s + p.stock, 0);
    const soldCount = myProducts.reduce((s, p) => s + (p.soldCount || 0), 0);
    const uniqueCustomers = new Set(myOrders.map((o) => o.buyerId)).size;
    const deliveredOrders = myOrders.filter((o) => o.orderStatus === 'delivered').length;
    const fulfillmentPct = myOrders.length > 0 ? Math.round((deliveredOrders / myOrders.length) * 100) : 0;
    return {
      grossRevenue,
      netRevenue,
      ordersCount: myOrders.length,
      availableStock,
      productsCount: myProducts.length,
      soldCount,
      uniqueCustomers,
      deliveredOrders,
      fulfillmentPct,
    };
  }, [myOrders, myProducts, effectiveCommissionRate]);

  // Build real-data SVG line/area performance series (by order status & cumulative revenue)
  const performanceChart = useMemo(() => {
    const toMs = (val: unknown): number => {
      if (!val) return 0;
      if (typeof val === 'number') return val;
      if (typeof val === 'string') {
        const parsed = Date.parse(val);
        return Number.isNaN(parsed) ? 0 : parsed;
      }
      if (typeof val === 'object') {
        const rec = val as { toMillis?: () => number; seconds?: number };
        if (typeof rec.toMillis === 'function') return rec.toMillis();
        if (typeof rec.seconds === 'number') return rec.seconds * 1000;
      }
      return 0;
    };

    const sortedValid = myOrders
      .filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded')
      .sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));

    let points: Array<{ label: string; value: number }> = [];
    if (sortedValid.length >= 2) {
      let running = 0;
      const dayBuckets = new Map<string, number>();
      for (const order of sortedValid) {
        const ms = toMs(order.createdAt);
        const dayLabel = ms
          ? new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })
          : `#${order.id.slice(-3)}`;
        dayBuckets.set(dayLabel, (dayBuckets.get(dayLabel) || 0) + order.totalAmount);
      }
      if (dayBuckets.size >= 2) {
        points = Array.from(dayBuckets.entries())
          .slice(-7)
          .map(([label, amount]) => {
            running += amount;
            return { label, value: running };
          });
      } else {
        points = sortedValid.slice(-7).map((order, i) => {
          running += order.totalAmount;
          return { label: `#${i + 1}`, value: running };
        });
      }
    } else {
      points = [
        { label: 'Attente', value: myOrders.filter((o) => o.orderStatus === 'pending').length },
        { label: 'Confirmées', value: myOrders.filter((o) => o.orderStatus === 'confirmed' || o.orderStatus === 'preparing').length },
        { label: 'Livraison', value: myOrders.filter((o) => o.orderStatus === 'in_delivery').length },
        { label: 'Livrées', value: myOrders.filter((o) => o.orderStatus === 'delivered').length },
      ];
    }

    const isRevenueSeries = sortedValid.length >= 2;
    const width = 420;
    const height = 175;
    const padLeft = 24;
    const padRight = 24;
    const padTop = 22;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const maxVal = Math.max(1, ...points.map((p) => p.value));

    const coords = points.map((p, idx) => {
      const x =
        points.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (points.length - 1)) * plotW;
      const y = padTop + plotH - (p.value / maxVal) * plotH;
      return { ...p, x, y };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    return {
      isRevenueSeries,
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotH,
      coords,
      linePath,
      areaPath,
    };
  }, [myOrders]);

  if (!myShop) {
    if (!canPublish) {
      return (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
          <Store className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Compte temporairement désactivé
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Réactivez votre compte dans Paramètres pour gérer votre boutique et publier vos articles.
          </p>
        </div>
      );
    }
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <Store className="w-10 h-10 text-emerald-600 mx-auto" />
        <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Ouvrez votre boutique gratuitement
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Votre compte unique vous permet d’acheter et de vendre. Rendez-vous dans Publier pour lancer votre boutique en quelques secondes.
        </p>
        <button
          type="button"
          onClick={() => setActiveTab('publier')}
          className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
        >
          Créer ma boutique
        </button>
      </div>
    );
  }

  const isShopOpen = myShop.isOpen !== false;

  const handleToggleShopOpen = async () => {
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier le statut de votre boutique.', 'info');
      return;
    }
    const nextOpen = !isShopOpen;
    setTogglingOpen(true);
    try {
      await updateDoc(doc(db, 'shops', myShop.id), {
        isOpen: nextOpen,
        updatedAt: serverTimestamp(),
      });
      notifyToast(
        nextOpen
          ? 'Boutique ouverte : les clients peuvent à nouveau commander.'
          : 'Boutique fermée : vos produits restent visibles mais les achats sont suspendus.',
        nextOpen ? 'success' : 'info',
      );
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de changer le statut de la boutique.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${myShop.id}`);
    } finally {
      setTogglingOpen(false);
    }
  };

  const resolveOrderPaymentDoc = async (order: Order): Promise<DocumentSnapshot | null> => {
    if (!firebaseUser) return null;
    if (order.paymentId) {
      const snap = await getDoc(doc(db, 'payments', order.paymentId)).catch(() => null);
      if (snap?.exists()) return snap;
    }
    const deterministicId = sanitizeId(`pay_${order.id}`);
    const deterministicSnap = await getDoc(doc(db, 'payments', deterministicId)).catch(() => null);
    if (deterministicSnap?.exists()) return deterministicSnap;

    const legacySnap = await getDocs(
      query(
        collection(db, 'payments'),
        where('shopOwnerId', '==', firebaseUser.uid),
        where('orderId', '==', order.id),
        limit(1),
      ),
    ).catch(() => null);
    return legacySnap && !legacySnap.empty ? legacySnap.docs[0] : null;
  };

  const handleAdvanceOrder = async (order: Order, nextStatus: OrderStatus) => {
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer les commandes.', 'info');
      return;
    }
    const courierName = order.courierName ?? '';
    const rawCourierId = (order.courierId ?? '').trim();
    const nextCourierId = rawCourierId ? sanitizeId(rawCourierId) : '';
    const statusLabel = ORDER_STATUS_LABELS[nextStatus]?.label || nextStatus;
    setBusyOrderId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        orderStatus: nextStatus,
        courierId: nextCourierId,
        courierName: clampStr(courierName, 80),
        updatedAt: serverTimestamp(),
      });
      const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientId: order.buyerId,
        senderId: firebaseUser.uid,
        orderId: order.id,
        title: `Commande #${order.id.slice(-8)} : ${statusLabel}`,
        body: clampStr(
          `${myShop.name} a mis à jour votre commande (${statusLabel})${courierName ? ` · Livreur : ${courierName}` : ''}.`,
          300,
        ),
        type: 'order',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      notifyToast(`Commande mise à jour : ${statusLabel}`, 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour cette commande.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyOrderId(null);
    }
  };


  const handleAssignCourierToAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myShop) return;
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer les commandes.', 'info');
      return;
    }
    const raw = bulkCourierUid.trim();
    const nextCourierId = raw ? sanitizeId(raw) : '';
    if (!nextCourierId) {
      notifyToast('Entrez un ID livreur (UID) valide.', 'error');
      return;
    }
    setBulkCourierUid(nextCourierId);
    try {
      window.localStorage.setItem(`shopconnect_bulk_courier_${myShop.id}`, nextCourierId);
    } catch {
      // Ignore storage quota/privacy errors
    }

    const targetOrders = visibleOrders.filter(
      (o) =>
        o.orderStatus !== 'delivered' &&
        o.orderStatus !== 'cancelled' &&
        o.orderStatus !== 'refunded',
    );
    if (targetOrders.length === 0) {
      notifyToast('ID livreur enregistré. Aucune livraison en cours à assigner.', 'info');
      return;
    }

    setAssigningAllCouriers(true);
    try {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < targetOrders.length; i += CHUNK_SIZE) {
        const chunk = targetOrders.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((order) => {
          batch.update(doc(db, 'orders', order.id), {
            courierId: nextCourierId,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      notifyToast(
        `${targetOrders.length} livraison(s) assignée(s) au livreur ${nextCourierId}`,
        'success',
      );
    } catch (err) {
      notifyToast(
        getFriendlyErrorMessage(err, 'Impossible d’assigner ce livreur à toutes les livraisons.'),
        'error',
      );
      logFirestoreError(err, OperationType.UPDATE, `orders/bulk_${myShop.id}`);
    } finally {
      setAssigningAllCouriers(false);
    }
  };

  const handleSetPaymentStatus = async (order: Order, nextPaymentStatus: 'paid' | 'failed') => {
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier un paiement.', 'info');
      return;
    }
    setBusyOrderId(order.id);
    try {
      const payDoc = await resolveOrderPaymentDoc(order);
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        paymentStatus: nextPaymentStatus,
        updatedAt: serverTimestamp(),
      });
      if (payDoc?.exists() && payDoc.data()?.status !== 'refunded') {
        batch.update(payDoc.ref, {
          status: nextPaymentStatus === 'paid' ? 'succeeded' : 'failed',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      notifyToast(
        nextPaymentStatus === 'paid' ? 'Paiement marqué comme Payé' : 'Paiement marqué comme Non payé',
        nextPaymentStatus === 'paid' ? 'success' : 'info',
      );
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour le paiement.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleVerifyQrLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedId = extractOrderIdFromQrInput(qrLookupInput);
    if (!parsedId) {
      notifyToast('Lien ou identifiant de commande invalide.', 'error');
      return;
    }
    setVerifiedOrderId(parsedId);
  };

  const handleDeleteOrder = async (order: Order) => {
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de supprimer une commande.', 'info');
      setConfirmDeleteOrderId(null);
      return;
    }
    setDeletingOrderId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        hiddenByMerchant: true,
        updatedAt: serverTimestamp(),
      });
      setConfirmDeleteOrderId(null);
      notifyToast('Commande supprimée de votre liste', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer cette commande.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setDeletingOrderId(null);
    }
  };

  const subAccess = merchantSubscription?.access;
  const subPriceXof = merchantSubscription?.priceXof ?? 5000;

  const showOverview = section !== 'orders';
  const showOrders = section !== 'overview';

  return (
    <div className="space-y-6">
      {showOverview && (
        <>
          {/* Bouton Ouvrir / Fermer ma boutique + Statut EN LIGNE / HORS LIGNE */}
          <div
            className={`rounded-3xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
              isShopOpen
                ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900'
                : 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                disabled={togglingOpen}
                onClick={() => void handleToggleShopOpen()}
                aria-label={isShopOpen ? 'Fermer ma boutique' : 'Ouvrir ma boutique'}
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform active:scale-95 disabled:opacity-60 ${
                  isShopOpen
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-rose-600 text-white hover:bg-rose-700'
                }`}
              >
                <Power className="w-6 h-6" />
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                    {isShopOpen ? 'Boutique ouverte' : 'Boutique fermée'}
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-black tracking-wide uppercase ${
                      isShopOpen
                        ? 'bg-emerald-600 text-white'
                        : 'bg-rose-600 text-white'
                    }`}
                  >
                    {isShopOpen ? 'EN LIGNE' : 'HORS LIGNE'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isShopOpen
                    ? 'Vos produits sont disponibles à la commande.'
                    : 'Vos produits restent visibles mais les achats sont suspendus.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={togglingOpen}
              onClick={() => void handleToggleShopOpen()}
              className={`min-h-[44px] px-5 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                isShopOpen
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              <Power className="w-4 h-4" />
              {togglingOpen
                ? 'Mise à jour...'
                : isShopOpen
                  ? 'Fermer ma boutique'
                  : 'Ouvrir ma boutique'}
            </button>
          </div>

          {!freeLaunchMode && merchantSubscription && subAccess && (
            <div
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                subAccess.state === 'active'
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                  : subAccess.state === 'trial_active'
                    ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-900 text-sky-900 dark:text-sky-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
              }`}
            >
              <div className="flex items-start gap-2.5 text-xs">
                <CreditCard className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    {subAccess.state === 'active'
                      ? `Abonnement actif · ${subAccess.daysRemaining} jour(s) restant(s)`
                      : subAccess.state === 'trial_active'
                        ? `Essai gratuit actif · ${subAccess.daysRemaining} jour(s) restant(s)`
                        : subAccess.state === 'trial_expired'
                          ? 'Votre période d’essai gratuite est terminée'
                          : subAccess.state === 'suspended'
                            ? 'Votre abonnement commerçant est suspendu'
                            : 'Votre abonnement mensuel a expiré'}
                  </p>
                  <p className="opacity-85 mt-0.5">
                    {subAccess.allowed
                      ? `Tarif de renouvellement : ${formatXOF(subPriceXof)} / 30 jours.`
                      : 'Votre boutique est temporairement masquée jusqu’au renouvellement.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openSubscriptionTab}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
              >
                {subAccess.allowed
                  ? 'Mon abonnement'
                  : `Activer — ${formatXOF(subPriceXof)}`}
              </button>
            </div>
          )}

          {/* 2×3 KPI Grid matching sketch */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Chiffre d’affaires</p>
              <p className="text-lg sm:text-xl font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100 mt-1 truncate">
                {formatXOF(stats.grossRevenue)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Revenus</p>
              <p className="text-lg sm:text-xl font-mono-num tabular-nums font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 truncate">
                {formatXOF(stats.netRevenue)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Commandes</p>
              <p className="text-lg sm:text-xl font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                {stats.ordersCount}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Stock</p>
              <p className="text-lg sm:text-xl font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                {stats.availableStock}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Produits</p>
              <p className="text-lg sm:text-xl font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                {stats.productsCount}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                {stats.soldCount} vendu(s)
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Clients</p>
              <p className="text-lg sm:text-xl font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                {stats.uniqueCustomers}
              </p>
            </div>
          </div>

          {/* Line/Area Performance Chart + WaveProgressRing fulfillment */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  {performanceChart.isRevenueSeries
                    ? 'Courbe des performances (CA cumulé)'
                    : 'Répartition des commandes'}
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">Données réelles</span>
              </div>
              <svg
                viewBox={`0 0 ${performanceChart.width} ${performanceChart.height}`}
                className="w-full h-44 sm:h-48 overflow-visible"
                role="img"
                aria-label="Graphique de performance de la boutique"
              >
                <defs>
                  <linearGradient id="merchantAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {/* Horizontal gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = performanceChart.padTop + performanceChart.plotH * t;
                  return (
                    <line
                      key={t}
                      x1={performanceChart.padLeft}
                      y1={y}
                      x2={performanceChart.width - performanceChart.padRight}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeWidth="1"
                      strokeDasharray={t === 1 ? undefined : '4 4'}
                    />
                  );
                })}
                {/* Vertical guide lines at data points */}
                {performanceChart.coords.map((c, idx) => (
                  <line
                    key={`vg-${idx}`}
                    x1={c.x}
                    y1={performanceChart.padTop}
                    x2={c.x}
                    y2={performanceChart.padTop + performanceChart.plotH}
                    className="stroke-slate-100 dark:stroke-slate-800/70"
                    strokeWidth="1"
                  />
                ))}
                {/* Area fill */}
                {performanceChart.areaPath && (
                  <path d={performanceChart.areaPath} fill="url(#merchantAreaGrad)" />
                )}
                {/* Curve line */}
                {performanceChart.linePath && (
                  <path
                    d={performanceChart.linePath}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {/* Data points & labels */}
                {performanceChart.coords.map((c, idx) => (
                  <g key={`pt-${idx}`}>
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r="5"
                      className="fill-white dark:fill-slate-900 stroke-emerald-600"
                      strokeWidth="3"
                    />
                    <text
                      x={c.x}
                      y={c.y - 11}
                      textAnchor="middle"
                      className="fill-slate-700 dark:fill-slate-200 text-[10px] font-bold font-mono-num"
                    >
                      {performanceChart.isRevenueSeries
                        ? `${Math.round(c.value / 1000)}k`
                        : c.value}
                    </text>
                    <text
                      x={c.x}
                      y={performanceChart.height - 10}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                    >
                      {c.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 flex flex-col items-center justify-center text-center gap-3">
              <WaveProgressRing
                percent={stats.fulfillmentPct}
                size={128}
                label="Livrées"
                tone="emerald"
              />
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Taux de livraison
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {stats.deliveredOrders} / {stats.ordersCount} commande(s) livrée(s)
                </p>
              </div>
            </div>
          </div>

          {/* Video Unlock & 24h Cooldown Status (moved from PublishView) */}
          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
              videoUnlock.unlocked && videoCooldown.canPublish
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25'
                : videoUnlock.unlocked
                  ? 'border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/25'
                  : 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                {videoUnlock.unlocked && videoCooldown.canPublish ? (
                  <Unlock className="w-4 h-4 text-emerald-600" />
                ) : videoUnlock.unlocked ? (
                  <Clock className="w-4 h-4 text-sky-600" />
                ) : (
                  <Lock className="w-4 h-4 text-amber-600" />
                )}
                {videoUnlock.unlocked
                  ? videoCooldown.canPublish
                    ? 'Publication vidéo : Disponible (1 / 24 h)'
                    : 'Publication vidéo en attente (1 / 24 h)'
                  : 'Publication vidéo : Verrouillée'}
              </span>
              {!videoUnlock.unlocked && (
                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  2 conditions requises
                </span>
              )}
            </div>

            {videoUnlock.unlocked && !videoCooldown.canPublish && (
              <div className="flex items-center gap-3.5 pt-1">
                <WaveProgressRing
                  percent={videoCooldown.elapsedPct}
                  size={68}
                  tone="sky"
                />
                <div className="min-w-0 space-y-1 text-xs">
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    Prochaine vidéo autorisée le{' '}
                    <span className="tabular-nums text-sky-700 dark:text-sky-300">
                      {videoCooldown.nextAllowedLabel}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Temps restant :{' '}
                    <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {formatRemainingDuration(videoCooldown.remainingMs)}
                    </span>{' '}
                    · Limite appliquée côté serveur.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Clients obtenus</span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                    {videoUnlock.uniqueCustomers} / {videoUnlock.minClients}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${videoUnlock.clientsPct}%` }}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Mentions « J’aime »</span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                    {videoUnlock.totalLikes} / {videoUnlock.minLikes}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${videoUnlock.likesPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {showOrders && (
        <>
          {/* Orders & Courier Dispatch Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-600" />
              Commandes reçues ({visibleOrders.length})
            </h3>
            <form onSubmit={(e) => void handleAssignCourierToAll(e)} className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Truck className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={bulkCourierUid}
                  onChange={(e) => setBulkCourierUid(e.target.value)}
                  placeholder="ID livreur (UID) pour toutes les livraisons"
                  title="Identifiant UID du compte livreur à appliquer à toutes vos livraisons en cours"
                  aria-label="ID livreur (UID) pour toutes les livraisons"
                  className="w-full pl-8 pr-2.5 py-2 text-xs font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={assigningAllCouriers}
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60 transition-colors"
              >
                <Truck className="w-3.5 h-3.5" />
                {assigningAllCouriers ? 'Envoi...' : 'Appliquer'}
              </button>
              <button
                type="button"
                onClick={() => setShowQrLookup((prev) => !prev)}
                aria-label="Vérifier un QR commande"
                title="Vérifier un QR commande"
                aria-expanded={showQrLookup}
                className={`min-h-[34px] min-w-[34px] px-2 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
                  showQrLookup
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
          {showQrLookup && (
            <form onSubmit={handleVerifyQrLookup} className="flex items-center gap-2 sm:justify-end">
              <div className="relative flex-1 sm:flex-none sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={qrLookupInput}
                  onChange={(e) => setQrLookupInput(e.target.value)}
                  placeholder="Coller lien QR ou ID commande..."
                  className="w-full pl-8 pr-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <QrCode className="w-3.5 h-3.5" />
                Vérifier
              </button>
            </form>
          )}
        </div>
        {visibleOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Aucune commande reçue pour cette boutique pour le moment.
          </div>
        ) : (
          <div className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 bg-slate-50/70 dark:bg-slate-950/50">
            {visibleOrders.map((order) => {
              const qrUrl = buildSecureOrderQrUrl(order.id);
              const receiptCode = getOrderReceiptCode(order);
              const primaryItemTitle = order.items[0]?.title || 'Produit';
              const extraCount = order.items.length > 1 ? ` (+${order.items.length - 1})` : '';
              return (
                <div
                  key={order.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center gap-3.5 shadow-xs hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => setQrModalOrderId(order.id)}
                    aria-label={`Ouvrir le QR Code du reçu ${receiptCode}`}
                    title="Ouvrir le QR Code plein écran"
                    className="shrink-0 p-2 rounded-xl bg-white border border-slate-200 hover:border-emerald-500 shadow-xs transition-colors"
                  >
                    <QRCodeSVG
                      value={qrUrl}
                      size={74}
                      level="M"
                      includeMargin={false}
                    />
                  </button>

                  <div className="flex-1 min-w-0 flex flex-col items-start justify-center gap-1">
                    <div className="w-full flex items-center justify-between gap-2">
                      <p className="font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {formatXOF(order.totalAmount)}
                      </p>
                      <span className="font-mono-num text-[11px] font-black text-emerald-700 dark:text-emerald-300 shrink-0">
                        {receiptCode}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate w-full">
                      {primaryItemTitle}{extraCount}
                    </p>
                    <div className="w-full flex items-center justify-between gap-2 pt-0.5">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {formatRelativeDate(order.createdAt)}
                      </p>
                      <button
                        type="button"
                        onClick={() => setDetailOrderId(order.id)}
                        className="min-h-[30px] px-3 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold whitespace-nowrap transition-colors"
                      >
                        Détails
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            {hasMoreOrders && (
              <div className="col-span-full p-2 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMoreOrders}
                  onClick={() => {
                    void loadMoreOrders();
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  {loadingMoreOrders ? 'Chargement...' : 'Charger plus de commandes'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dedicated "Plus info" Order Details Modal */}
      {(() => {
        const order = detailOrderId ? visibleOrders.find((o) => o.id === detailOrderId) : undefined;
        if (!order || typeof document === 'undefined') return null;
        const statusMeta = ORDER_STATUS_LABELS[order.orderStatus] || { label: order.orderStatus, tone: '' };
        const isBusy = busyOrderId === order.id;
        const hasGps = typeof order.deliveryLat === 'number' && typeof order.deliveryLng === 'number';
        const mapUrl = buildClientLocationUrl({
          lat: order.deliveryLat,
          lng: order.deliveryLng,
          address: order.deliveryAddress,
          city: order.deliveryCity,
        });
        const safeTel = (order.buyerPhone || '').replace(/[^\d+]/g, '');

        return createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Détails de la commande #${order.id.slice(-8)}`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setDetailOrderId(null);
            }}
            className="fixed inset-0 z-[90] bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div className="w-full max-w-2xl max-h-[92dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
              <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold font-mono-num">
                      Reçu {getOrderReceiptCode(order)} · #{order.id.slice(-8)}
                    </h3>
                    <span className={`text-xs font-bold ${statusMeta.tone}`}>
                      {statusMeta.label}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        order.paymentStatus === 'paid'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : order.paymentStatus === 'failed'
                            ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {PAYMENT_STATUS_LABELS[order.paymentStatus]?.label || order.paymentStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {formatXOF(order.totalAmount)} · {PAYMENT_METHOD_LABELS[order.paymentMethod]?.label || order.paymentMethod} · {formatRelativeDate(order.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailOrderId(null)}
                  aria-label="Fermer"
                  className="h-9 w-9 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Core client info matching sketch: Nom & GPS, Numéro, Quartier */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 divide-y divide-slate-200/80 dark:divide-slate-800">
                  <div className="p-3.5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <User className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Nom &amp; GPS
                        </p>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {order.buyerName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                          {hasGps && order.deliveryLat !== undefined && order.deliveryLng !== undefined
                            ? `${order.deliveryLat.toFixed(5)}, ${order.deliveryLng.toFixed(5)}`
                            : 'Position GPS non enregistrée'}
                        </p>
                      </div>
                    </div>
                    {mapUrl && (
                      <a
                        href={mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 min-h-[34px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>GPS</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Phone className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Numéro
                        </p>
                        <p className="text-sm font-semibold font-mono-num text-slate-900 dark:text-slate-100">
                          {order.buyerPhone || 'Non renseigné'}
                        </p>
                      </div>
                    </div>
                    {safeTel && (
                      <a
                        href={`tel:${safeTel}`}
                        className="shrink-0 min-h-[34px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Appeler
                      </a>
                    )}
                  </div>

                  <div className="p-3.5 flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Quartier / Adresse
                      </p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {order.deliveryAddress}
                        {order.deliveryCity ? `, ${order.deliveryCity}` : ''}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Product Images */}
                {order.items.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Image produit ({order.items.length})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {order.items.map((item, idx) => {
                        const matchedProd = products.find((p) => p.id === item.productId);
                        const imgUrl = resolveMediaUrl(
                          item.imageUrl || matchedProd?.imageUrl,
                          DEFAULT_PRODUCT_PLACEHOLDER,
                        );
                        return (
                          <div
                            key={`${order.id}_${item.productId}_${idx}`}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxImage({ url: imgUrl, title: item.title })}
                              className="block w-full aspect-[4/3] bg-white dark:bg-slate-900 cursor-zoom-in overflow-hidden"
                            >
                              <img
                                src={imgUrl}
                                alt={item.title}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  if (target.src !== DEFAULT_PRODUCT_PLACEHOLDER) {
                                    target.src = DEFAULT_PRODUCT_PLACEHOLDER;
                                  }
                                }}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <div className="p-3 text-xs flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {item.title}
                              </span>
                              <span className="font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
                                {item.quantity} × {formatXOF(item.price)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  {order.orderStatus === 'pending' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAdvanceOrder(order, 'confirmed')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Confirmer
                    </button>
                  )}
                  {(order.orderStatus === 'confirmed' || order.orderStatus === 'preparing') && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAdvanceOrder(order, 'in_delivery')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Expédier
                    </button>
                  )}
                  {order.orderStatus === 'in_delivery' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAdvanceOrder(order, 'delivered')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Marquer livrée
                    </button>
                  )}
                  {order.orderStatus !== 'refunded' && order.orderStatus !== 'cancelled' && order.paymentStatus !== 'paid' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSetPaymentStatus(order, 'paid')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Marquer payé
                    </button>
                  )}
                  {confirmDeleteOrderId === order.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingOrderId === order.id}
                        onClick={() => {
                          void handleDeleteOrder(order);
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
                      >
                        {deletingOrderId === order.id ? 'Suppression...' : 'Confirmer'}
                      </button>
                      <button
                        type="button"
                        disabled={deletingOrderId === order.id}
                        onClick={() => setConfirmDeleteOrderId(null)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-60"
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOrderId(order.id)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}

      {/* Full-Screen QR Code Page matching sketch (circular Retour + centered large QR + Suivant) */}
      {(() => {
        const orderIndex = qrModalOrderId
          ? visibleOrders.findIndex((o) => o.id === qrModalOrderId)
          : -1;
        const order = orderIndex >= 0 ? visibleOrders[orderIndex] : undefined;
        if (!order || typeof document === 'undefined') return null;
        const receiptCode = getOrderReceiptCode(order);
        const qrUrl = buildSecureOrderQrUrl(order.id);
        const hasNext = visibleOrders.length > 1;
        const nextOrder = hasNext
          ? visibleOrders[(orderIndex + 1) % visibleOrders.length]
          : null;

        return createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`QR Code reçu ${receiptCode}`}
            className="fixed inset-0 z-[100] w-screen h-[100dvh] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden"
          >
            {/* Top-left circular back button */}
            <header className="shrink-0 px-5 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-2 flex items-center">
              <button
                type="button"
                onClick={() => setQrModalOrderId(null)}
                aria-label="Retour"
                title="Retour"
                className="h-12 w-12 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            </header>

            {/* Centered large scannable QR code */}
            <main className="flex-1 flex flex-col items-center justify-center px-6 py-4 gap-5 overflow-y-auto">
              <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-center w-full max-w-[340px] aspect-square">
                <QRCodeSVG
                  value={qrUrl}
                  size={280}
                  level="M"
                  bgColor="#ffffff"
                  fgColor="#0f172a"
                  includeMargin={false}
                  className="w-full h-full max-w-[280px] max-h-[280px]"
                />
              </div>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums text-center">
                <span>{receiptCode}</span>
                <span aria-hidden="true" className="mx-2">·</span>
                <span>{formatXOF(order.totalAmount)}</span>
                {hasNext && (
                  <>
                    <span aria-hidden="true" className="mx-2">·</span>
                    <span>
                      {orderIndex + 1}/{visibleOrders.length}
                    </span>
                  </>
                )}
              </p>
            </main>

            {/* Bottom-right Suivant button */}
            <footer className="shrink-0 px-6 pt-2 pb-[calc(1.75rem+env(safe-area-inset-bottom,0px))] flex items-center justify-end min-h-[72px]">
              {nextOrder && (
                <button
                  type="button"
                  onClick={() => setQrModalOrderId(nextOrder.id)}
                  className="min-h-[48px] px-7 rounded-full bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-950 text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950"
                >
                  <span>Suivant</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </footer>
          </div>,
          document.body,
        );
      })()}

      <OrderQrVerifyModal orderId={verifiedOrderId} onClose={() => setVerifiedOrderId(null)} />

      {lightboxImage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.title}
            className="fixed inset-0 z-[120] bg-black/95 flex items-center justify-center p-4"
            onClick={() => setLightboxImage(null)}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Fermer l’image"
              className="fixed top-[calc(1rem+env(safe-area-inset-top,0px))] right-4 min-h-[42px] min-w-[42px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.title}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[88dvh] object-contain rounded-xl"
            />
          </div>,
          document.body,
        )}
        </>
      )}
    </div>
  );
}
