import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Store, TrendingUp, Package, Truck, Check, RotateCcw, QrCode, MapPin, CreditCard, Search, Video, Lock, Unlock, Trash2, X, Power } from 'lucide-react';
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
  getFriendlyErrorMessage,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import { extractOrderIdFromQrInput } from '../utils/orderQr';
import { computeVideoUnlockStatus } from '../utils/videoUnlock';
import { ClientLocationQrCard } from './ClientLocationQrCard';
import { OrderQrVerifyModal } from './OrderQrVerifyModal';
import {
  REGION_NAMES,
  getCommunes,
  getCoordsForLocation,
  getDepartments,
  getQuartiers,
  inferRegionFromCity,
} from '../data/senegalLocations';
import { hashPhoneSha256 } from '../utils/contactMatch';

export function MerchantDashboard() {
  const {
    myShop,
    products,
    orders,
    hasMoreOrders,
    loadingMoreOrders,
    loadMoreOrders,
    firebaseUser,
    isAdmin,
    canPublish,
    commissionRate,
    merchantSubscription,
    openSubscriptionTab,
    notifyToast,
    setActiveTab,
  } = useApp();

  const [shopName, setShopName] = useState(myShop?.name || '');
  const [shopDesc, setShopDesc] = useState(myShop?.description || '');
  const [shopPhone, setShopPhone] = useState(myShop?.phone || '');
  const [shopCity, setShopCity] = useState(myShop?.city || '');
  const [shopRegion, setShopRegion] = useState(myShop?.region || inferRegionFromCity(myShop?.city) || 'Dakar');
  const [shopDepartment, setShopDepartment] = useState(myShop?.department || '');
  const [shopCommune, setShopCommune] = useState(myShop?.commune || myShop?.city || '');
  const [shopQuartier, setShopQuartier] = useState(myShop?.quartier || '');
  const [shopWaveUrl, setShopWaveUrl] = useState(myShop?.waveBusinessUrl || '');
  const [savingShop, setSavingShop] = useState(false);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [courierDrafts, setCourierDrafts] = useState<Record<string, string>>({});
  const [courierIdDrafts, setCourierIdDrafts] = useState<Record<string, string>>({});
  const [openQrOrderIds, setOpenQrOrderIds] = useState<Record<string, boolean>>({});
  const [qrLookupInput, setQrLookupInput] = useState('');
  const [verifiedOrderId, setVerifiedOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    if (myShop) {
      setShopName(myShop.name || '');
      setShopDesc(myShop.description || '');
      setShopPhone(myShop.phone || '');
      setShopCity(myShop.city || '');
      const inferredRegion = myShop.region || inferRegionFromCity(myShop.city) || 'Dakar';
      setShopRegion(inferredRegion);
      const depts = getDepartments(inferredRegion);
      setShopDepartment(myShop.department || depts[0] || '');
      setShopCommune(myShop.commune || myShop.city || '');
      setShopQuartier(myShop.quartier || '');
      setShopWaveUrl(myShop.waveBusinessUrl || '');
    }
  }, [myShop]);

  const shopDepartments = getDepartments(shopRegion);
  const shopCommunes = getCommunes(shopRegion, shopDepartment);
  const shopQuartiers = getQuartiers(shopRegion, shopDepartment, shopCommune);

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
    const totalCommission = validOrders.reduce((s, o) => s + (o.commissionAmount || Math.round(o.subtotal * commissionRate)), 0);
    const netRevenue = Math.max(0, grossRevenue - totalCommission);
    const availableStock = myProducts.reduce((s, p) => s + p.stock, 0);
    const soldCount = myProducts.reduce((s, p) => s + (p.soldCount || 0), 0);
    const uniqueCustomers = new Set(myOrders.map((o) => o.buyerId)).size;
    return {
      grossRevenue,
      netRevenue,
      ordersCount: myOrders.length,
      availableStock,
      soldCount,
      uniqueCustomers,
    };
  }, [myOrders, myProducts, commissionRate]);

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

  // Build SVG bar data by order status / category
  const chartBars = useMemo(() => {
    const buckets = [
      { label: 'En attente', count: myOrders.filter((o) => o.orderStatus === 'pending').length },
      { label: 'Confirmées', count: myOrders.filter((o) => o.orderStatus === 'confirmed' || o.orderStatus === 'preparing').length },
      { label: 'Livraison', count: myOrders.filter((o) => o.orderStatus === 'in_delivery').length },
      { label: 'Livrées', count: myOrders.filter((o) => o.orderStatus === 'delivered').length },
    ];
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    return buckets.map((b) => ({ ...b, pct: Math.round((b.count / maxCount) * 100) }));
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

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier votre boutique.', 'info');
      return;
    }
    const cleanWaveUrl = clampStr(shopWaveUrl, 300);
    if (cleanWaveUrl) {
      try {
        const parsed = new URL(cleanWaveUrl);
        if (
          parsed.protocol !== 'https:' ||
          (parsed.hostname !== 'pay.wave.com' && parsed.hostname !== 'checkout.wave.com')
        ) {
          notifyToast('Le lien Wave Business doit commencer par https://pay.wave.com/', 'error');
          return;
        }
      } catch {
        notifyToast('Lien Wave Business invalide (ex : https://pay.wave.com/m/boutique)', 'error');
        return;
      }
    }
    const cleanName = clampStr(shopName || myShop.name, 80);
    if (cleanName.length < 2) {
      notifyToast('Le nom de la boutique doit contenir au moins 2 caractères.', 'error');
      return;
    }
    setSavingShop(true);
    try {
      const cleanPhone = clampStr(shopPhone, 30);
      const phoneHash = cleanPhone ? await hashPhoneSha256(cleanPhone) : '';
      const resolvedCity = clampStr(shopCommune || shopCity || shopRegion, 80) || myShop.city || 'Dakar';
      const coords = getCoordsForLocation({
        region: shopRegion,
        department: shopDepartment,
        commune: shopCommune,
        city: resolvedCity,
      });
      await updateDoc(doc(db, 'shops', myShop.id), {
        name: cleanName,
        description: clampStr(shopDesc, 600),
        phone: cleanPhone,
        ...(phoneHash ? { phoneHash } : {}),
        city: resolvedCity,
        region: clampStr(shopRegion, 80),
        department: clampStr(shopDepartment, 80),
        commune: clampStr(shopCommune || resolvedCity, 80),
        quartier: clampStr(shopQuartier, 80),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        waveBusinessUrl: cleanWaveUrl,
        updatedAt: serverTimestamp(),
      });
      notifyToast('Paramètres et localisation de la boutique enregistrés', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour la boutique.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${myShop.id}`);
    } finally {
      setSavingShop(false);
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
    const courierName = courierDrafts[order.id] ?? order.courierName ?? '';
    const rawCourierId = (courierIdDrafts[order.id] ?? order.courierId ?? '').trim();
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

  const handleAssignCourier = async (order: Order) => {
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer les commandes.', 'info');
      return;
    }
    const courierName = clampStr(courierDrafts[order.id] ?? order.courierName ?? '', 80);
    const rawCourierId = (courierIdDrafts[order.id] ?? order.courierId ?? '').trim();
    const nextCourierId = rawCourierId ? sanitizeId(rawCourierId) : '';
    setBusyOrderId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        courierId: nextCourierId,
        courierName,
        updatedAt: serverTimestamp(),
      });
      notifyToast(
        nextCourierId
          ? `Livreur assigné (${courierName || nextCourierId})`
          : 'Attribution livreur mise à jour',
        'success',
      );
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’assigner ce livreur.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRefundOrder = async (order: Order) => {
    if (!firebaseUser?.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de rembourser une commande.', 'info');
      return;
    }
    setBusyOrderId(order.id);
    try {
      const payDoc = await resolveOrderPaymentDoc(order);
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        orderStatus: 'refunded',
        paymentStatus: 'refunded',
        updatedAt: serverTimestamp(),
      });
      if (payDoc?.exists() && payDoc.data()?.status !== 'refunded') {
        batch.update(payDoc.ref, {
          status: 'refunded',
          updatedAt: serverTimestamp(),
        });
      }
      const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientId: order.buyerId,
        senderId: firebaseUser.uid,
        orderId: order.id,
        title: `Commande #${order.id.slice(-8)} remboursée`,
        body: clampStr(
          `${myShop.name} a validé le remboursement de ${formatXOF(order.totalAmount)}.`,
          300,
        ),
        type: 'order',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      notifyToast('Commande remboursée', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de rembourser cette commande.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyOrderId(null);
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

  return (
    <div className="space-y-6">
      {/* Bouton Ouvrir / Fermer ma boutique */}
      <div
        className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
          isShopOpen
            ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900'
            : 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
              isShopOpen
                ? 'bg-emerald-600 text-white'
                : 'bg-rose-600 text-white'
            }`}
          >
            <Power className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isShopOpen ? 'Boutique ouverte' : 'Boutique fermée'}
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  isShopOpen
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-600/15 text-rose-700 dark:text-rose-300'
                }`}
              >
                {isShopOpen ? '● En ligne' : '● Achats suspendus'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              {isShopOpen
                ? 'Les clients peuvent consulter vos produits et passer des commandes normalement.'
                : 'Les clients peuvent toujours voir vos produits, mais ne peuvent pas effectuer d’achats pour le moment.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={togglingOpen}
          onClick={() => void handleToggleShopOpen()}
          className={`min-h-[42px] px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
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

      {merchantSubscription && subAccess && (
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
                  ? `Tarif de renouvellement : ${formatXOF(subPriceXof)} / 30 jours via Wave Business.`
                  : 'Votre boutique est temporairement masquée jusqu’au paiement ou renouvellement.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openSubscriptionTab}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
          >
            {subAccess.allowed
              ? 'Mon abonnement'
              : `Activer mon abonnement — ${formatXOF(subPriceXof)}`}
          </button>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Chiffre d’affaires</p>
          <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1 truncate">
            {formatXOF(stats.grossRevenue)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Revenus nets</p>
          <p className="text-base sm:text-lg font-mono-num font-bold text-emerald-600 dark:text-emerald-400 mt-1 truncate">
            {formatXOF(stats.netRevenue)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Commandes</p>
          <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1">
            {stats.ordersCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Stock dispo</p>
          <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1">
            {stats.availableStock}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Produits vendus</p>
          <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1">
            {stats.soldCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Clients uniques</p>
          <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1">
            {stats.uniqueCustomers}
          </p>
        </div>
      </div>

      {/* Video Unlock Progress Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Video className="w-4 h-4 text-emerald-600" />
            Publication de vidéos
          </h3>
          <span
            className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
              videoUnlock.unlocked
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
            }`}
          >
            {videoUnlock.unlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {videoUnlock.unlocked ? 'Débloqué' : 'Verrouillé'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <div className="flex items-center justify-between font-medium">
              <span className="text-slate-600 dark:text-slate-400">Clients obtenus</span>
              <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                {videoUnlock.uniqueCustomers} / {videoUnlock.minClients}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${videoUnlock.clientsPct}%` }}
              />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between font-medium">
              <span className="text-slate-600 dark:text-slate-400">Mentions « J’aime »</span>
              <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                {videoUnlock.totalLikes} / {videoUnlock.minLikes}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${videoUnlock.likesPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Chart + Shop Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              Répartition des commandes
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">Temps réel</span>
          </div>
          <svg viewBox="0 0 400 160" className="w-full h-40" role="img" aria-label="Répartition des commandes par statut">
            {chartBars.map((bar, idx) => {
              const x = 30 + idx * 92;
              const h = bar.count === 0 ? 4 : Math.max(12, Math.round((bar.pct / 100) * 95));
              const y = 120 - h;
              return (
                <g key={bar.label}>
                  <rect
                    x={x}
                    y={y}
                    width={52}
                    height={h}
                    rx={bar.count === 0 ? 2 : 8}
                    className={bar.count === 0 ? 'fill-slate-200 dark:fill-slate-800' : 'fill-emerald-600/90'}
                  />
                  <text x={x + 26} y={y - 6} textAnchor="middle" className="fill-slate-700 dark:fill-slate-200 text-[11px] font-semibold">
                    {bar.count}
                  </text>
                  <text x={x + 26} y={142} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
                    {bar.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <form
          onSubmit={handleSaveShop}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Store className="w-4 h-4 text-emerald-600" />
            Paramètres de ma boutique
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="Nom de boutique"
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="tel"
              value={shopPhone}
              onChange={(e) => setShopPhone(e.target.value)}
              placeholder="Téléphone"
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={shopRegion}
              onChange={(e) => {
                const r = e.target.value;
                setShopRegion(r);
                const d = getDepartments(r)[0] || '';
                setShopDepartment(d);
                const c = getCommunes(r, d)[0] || '';
                setShopCommune(c);
                setShopCity(c || r);
                setShopQuartier(getQuartiers(r, d, c)[0] || '');
              }}
              aria-label="Région de la boutique"
              className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {REGION_NAMES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <select
              value={shopDepartment}
              onChange={(e) => {
                const d = e.target.value;
                setShopDepartment(d);
                const c = getCommunes(shopRegion, d)[0] || '';
                setShopCommune(c);
                setShopCity(c || shopRegion);
                setShopQuartier(getQuartiers(shopRegion, d, c)[0] || '');
              }}
              aria-label="Département de la boutique"
              className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {shopDepartments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              value={shopCommune}
              onChange={(e) => {
                const c = e.target.value;
                setShopCommune(c);
                setShopCity(c);
                setShopQuartier(getQuartiers(shopRegion, shopDepartment, c)[0] || '');
              }}
              aria-label="Commune de la boutique"
              className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {shopCommunes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              value={shopQuartier}
              onChange={(e) => setShopQuartier(e.target.value)}
              aria-label="Quartier de la boutique"
              className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {shopQuartiers.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Lien marchand Wave Business (optionnel)
            </label>
            <input
              type="url"
              value={shopWaveUrl}
              onChange={(e) => setShopWaveUrl(e.target.value)}
              placeholder="https://pay.wave.com/m/votre-boutique"
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <textarea
            rows={2}
            value={shopDesc}
            onChange={(e) => setShopDesc(e.target.value)}
            placeholder="Description"
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={savingShop}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            {savingShop ? 'Enregistrement...' : 'Mettre à jour la boutique'}
          </button>
        </form>
      </div>

      {/* Orders & Courier Dispatch Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Package className="w-4 h-4 text-emerald-600" />
            Commandes reçues ({visibleOrders.length})
          </h3>
          <form onSubmit={handleVerifyQrLookup} className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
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
        </div>
        {visibleOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Aucune commande reçue pour cette boutique pour le moment.
          </div>
        ) : (
          <div className="p-3 sm:p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/50">
            {visibleOrders.map((order) => {
              const statusMeta = ORDER_STATUS_LABELS[order.orderStatus] || { label: order.orderStatus, tone: '' };
              const isBusy = busyOrderId === order.id;
              const showClientQr = Boolean(openQrOrderIds[order.id]);
              const hasGps = typeof order.deliveryLat === 'number' && typeof order.deliveryLng === 'number';
              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-xs"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-2.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                          #{order.id.slice(-8)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${statusMeta.tone}`}>{statusMeta.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          {PAYMENT_METHOD_LABELS[order.paymentMethod]?.label || order.paymentMethod}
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
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">{formatRelativeDate(order.createdAt)}</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {order.buyerName} · {order.buyerPhone}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          Livraison : {order.deliveryAddress}, {order.deliveryCity}
                          {hasGps && order.deliveryLat !== undefined && order.deliveryLng !== undefined
                            ? ` (GPS ${order.deliveryLat.toFixed(4)}, ${order.deliveryLng.toFixed(4)})`
                            : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Total :{' '}
                          <span className="font-mono-num font-semibold text-emerald-600">
                            {formatXOF(order.totalAmount)}
                          </span>
                        </span>
                      </p>

                      {order.items.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {order.items.map((item, idx) => {
                            const matchedProd = products.find((p) => p.id === item.productId);
                            const imgUrl = resolveMediaUrl(
                              item.imageUrl || matchedProd?.imageUrl,
                              DEFAULT_PRODUCT_PLACEHOLDER,
                            );
                            return (
                              <div
                                key={`${order.id}_${item.productId}_${idx}`}
                                className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-1.5 pr-3 max-w-full sm:max-w-[260px]"
                              >
                                <button
                                  type="button"
                                  onClick={() => setLightboxImage({ url: imgUrl, title: item.title })}
                                  title="Voir l’image en plein écran"
                                  aria-label={`Voir l’image de ${item.title}`}
                                  className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0 cursor-zoom-in"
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
                                <div className="min-w-0 text-xs">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {item.title}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                    {item.quantity} × {formatXOF(item.price)}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVerifiedOrderId(order.id)}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        Fiche
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenQrOrderIds((prev) => ({ ...prev, [order.id]: !prev[order.id] }))
                        }
                        className="min-h-[34px] px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        {showClientQr ? 'Masquer QR' : 'QR commande'}
                      </button>

                      <div className="relative flex-1 sm:flex-initial min-w-[140px]">
                        <Truck className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={courierDrafts[order.id] ?? order.courierName ?? ''}
                          onChange={(e) =>
                            setCourierDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          placeholder="Nom du livreur"
                          className="pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-full sm:w-40"
                        />
                      </div>
                      <input
                        type="text"
                        value={courierIdDrafts[order.id] ?? order.courierId ?? ''}
                        onChange={(e) =>
                          setCourierIdDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder="ID livreur (UID)"
                        title="Identifiant UID du compte livreur pour afficher la course dans son espace Livraisons"
                        className="px-2.5 py-1.5 text-xs font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-full sm:w-36"
                      />
                      {((courierIdDrafts[order.id] !== undefined &&
                        courierIdDrafts[order.id].trim() !== (order.courierId || '')) ||
                        (courierDrafts[order.id] !== undefined &&
                          courierDrafts[order.id].trim() !== (order.courierName || ''))) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAssignCourier(order)}
                          className="px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold disabled:opacity-50"
                        >
                          Assigner
                        </button>
                      )}

                      {order.orderStatus === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAdvanceOrder(order, 'confirmed')}
                          className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Confirmer
                        </button>
                      )}
                      {(order.orderStatus === 'confirmed' || order.orderStatus === 'preparing') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAdvanceOrder(order, 'in_delivery')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Expédier
                        </button>
                      )}
                      {order.orderStatus === 'in_delivery' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAdvanceOrder(order, 'delivered')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Marquer livrée
                        </button>
                      )}
                      {order.orderStatus !== 'refunded' && order.orderStatus !== 'cancelled' && order.paymentStatus !== 'paid' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetPaymentStatus(order, 'paid')}
                          className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Marquer payé
                        </button>
                      )}
                      {order.orderStatus !== 'refunded' && order.orderStatus !== 'cancelled' && order.paymentStatus === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetPaymentStatus(order, 'failed')}
                          className="min-h-[34px] px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold disabled:opacity-50"
                        >
                          Non payé
                        </button>
                      )}
                      {order.orderStatus !== 'refunded' && order.orderStatus !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRefundOrder(order)}
                          className="min-h-[34px] px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Rembourser
                        </button>
                      )}
                      {confirmDeleteOrderId === order.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingOrderId === order.id}
                            onClick={() => void handleDeleteOrder(order)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
                          >
                            {deletingOrderId === order.id ? 'Suppression...' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingOrderId === order.id}
                            onClick={() => setConfirmDeleteOrderId(null)}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-60"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOrderId(order.id)}
                          className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Supprimer
                        </button>
                      )}
                    </div>
                  </div>

                  {showClientQr && (
                    <ClientLocationQrCard
                      compact
                      orderId={order.id}
                      title={`QR Commande #${order.id.slice(-8)} · ${order.buyerName}`}
                      lat={order.deliveryLat}
                      lng={order.deliveryLng}
                      address={order.deliveryAddress}
                      city={order.deliveryCity}
                    />
                  )}
                </div>
              );
            })}
            {hasMoreOrders && (
              <div className="p-4 flex justify-center">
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
    </div>
  );
}
