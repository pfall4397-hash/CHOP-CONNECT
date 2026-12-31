import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Trash2,
  Plus,
  Minus,
  Truck,
  CheckCircle2,
  ShoppingBag,
  Navigation,
  MapPin,
  Smartphone,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { PaymentMethod, Shop } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_PRODUCT_PLACEHOLDER,
  formatXOF,
  getApiUrl,
  getFriendlyErrorMessage,
  hasApiBackend,
  PAYMENT_METHOD_LABELS,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import { ClientLocationQrCard, requestBrowserLocation } from './ClientLocationQrCard';
import type { GeoCoords } from './ClientLocationQrCard';
import { generateUniqueOrderReceiptCode } from '../utils/orderReceipt';
import {
  copyTextToClipboard,
  formatWavePhoneDisplay,
  getShopWavePhone,
  getWavePhoneDigits,
  isSafeWaveUrl,
} from '../utils/wave';

export function CartCheckoutDrawer() {
  const {
    cartItems,
    isCartOpen,
    setIsCartOpen,
    updateCartQty,
    removeFromCart,
    firebaseUser,
    userProfile,
    canBuy,
    setIsAuthModalOpen,
    shops,
    firestoreProductIds,
    effectiveCommissionRate,
    notifyToast,
    setActiveTab,
  } = useApp();

  const [buyerName, setBuyerName] = useState(userProfile?.displayName || firebaseUser?.displayName || '');
  const [buyerPhone, setBuyerPhone] = useState(userProfile?.phone || '+221 77 ');
  const [deliveryCity, setDeliveryCity] = useState(userProfile?.city || 'Dakar');
  const [deliveryAddress, setDeliveryAddress] = useState(userProfile?.address || '');
  const paymentMethod: PaymentMethod = 'cod';
  const [submitting, setSubmitting] = useState(false);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [deliveryCoords, setDeliveryCoords] = useState<GeoCoords | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [waveNotifiedOrderIds, setWaveNotifiedOrderIds] = useState<Record<string, boolean>>({});
  const [notifyingOrderId, setNotifyingOrderId] = useState<string | null>(null);
  const [confirmedOrders, setConfirmedOrders] = useState<
    {
      orderId: string;
      receiptCode: string;
      paymentId: string;
      providerRef: string;
      method: PaymentMethod;
      amount: number;
      shopName: string;
      shopOwnerId: string;
      merchantWavePhone: string;
      merchantWaveUrl: string | null;
      senderWaveMasked: string;
      mode: string;
      checkoutUrl: string | null;
      sessionId: string | null;
      paid: boolean;
      deliveryAddress: string;
      deliveryCity: string;
      deliveryLat?: number;
      deliveryLng?: number;
    }[]
  >([]);

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    try {
      const saved = localStorage.getItem(`shopconnect_client_geo_${firebaseUser.uid}`);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<GeoCoords>;
        if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
          setDeliveryCoords({ lat: parsed.lat, lng: parsed.lng });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (userProfile) {
      if (userProfile.displayName) setBuyerName(userProfile.displayName);
      if (userProfile.phone) {
        setBuyerPhone(userProfile.phone);
      }
      if (userProfile.city) setDeliveryCity(userProfile.city);
      if (userProfile.address) setDeliveryAddress(userProfile.address);
    }
  }, [userProfile]);

  useEffect(() => {
    if (!isCartOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !submitting) {
        setConfirmedOrders([]);
        setIsCartOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isCartOpen, submitting, setIsCartOpen]);

  const subtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    [cartItems],
  );
  const deliveryFee = subtotal >= 50000 || subtotal === 0 ? 0 : 1500;
  const totalAmount = subtotal + deliveryFee;

  const handleCopy = async (key: string, value: string, label: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      notifyToast(`${label} copié`, 'success');
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } else {
      notifyToast('Impossible de copier automatiquement.', 'error');
    }
  };

  const handleNotifyWaveSent = async (ord: {
    orderId: string;
    receiptCode: string;
    shopOwnerId: string;
    amount: number;
    senderWaveMasked: string;
  }) => {
    if (!firebaseUser || !firebaseUser.emailVerified || !ord.shopOwnerId) {
      notifyToast('Vérifiez votre e-mail pour prévenir le vendeur.', 'info');
      return;
    }
    setNotifyingOrderId(ord.orderId);
    try {
      const batch = writeBatch(db);
      const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const senderName = clampStr(buyerName || userProfile?.displayName || 'Un client', 80);
      const senderLabel = ord.senderWaveMasked ? ` (${ord.senderWaveMasked})` : '';
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientId: ord.shopOwnerId,
        senderId: firebaseUser.uid,
        orderId: ord.orderId,
        title: `Paiement Wave envoyé · ${ord.receiptCode}`,
        body: clampStr(
          `${senderName}${senderLabel} indique avoir envoyé ${formatXOF(ord.amount)} par Wave. Vérifiez votre compte Wave puis confirmez la réception.`,
          300,
        ),
        type: 'payment',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setWaveNotifiedOrderIds((prev) => ({ ...prev, [ord.orderId]: true }));
      notifyToast('Le vendeur a été prévenu ! Il confirmera dès réception.', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de prévenir le vendeur.'), 'error');
    } finally {
      setNotifyingOrderId(null);
    }
  };

  const closeDrawer = () => {
    if (submitting) return;
    setConfirmedOrders([]);
    setIsCartOpen(false);
  };

  if (!isCartOpen) return null;

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!canBuy) {
      notifyToast('Un compte actif est requis pour finaliser vos achats.', 'error');
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de commander.', 'error');
      return;
    }
    if (cartItems.length === 0) return;

    const cleanName = clampStr(buyerName || userProfile?.displayName || 'Client', 80);
    const cleanPhone = clampStr(buyerPhone, 30);
    const cleanCity = clampStr(deliveryCity, 80) || 'Dakar';
    const cleanAddr = clampStr(deliveryAddress, 250);

    if (cleanPhone.length < 4 || cleanAddr.length < 3) {
      notifyToast('Veuillez renseigner votre numéro et adresse de livraison.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      // Automatically refresh GPS position when confirming and paying (non-blocking fallback if unavailable)
      let effectiveCoords: GeoCoords | null = deliveryCoords;
      setLocatingGps(true);
      try {
        const freshCoords = await requestBrowserLocation({
          timeout: 6000,
          maximumAge: 0,
        });
        if (
          Number.isFinite(freshCoords.lat) &&
          Number.isFinite(freshCoords.lng) &&
          freshCoords.lat >= -90 &&
          freshCoords.lat <= 90 &&
          freshCoords.lng >= -180 &&
          freshCoords.lng <= 180
        ) {
          effectiveCoords = freshCoords;
          setDeliveryCoords(freshCoords);
          try {
            localStorage.setItem(
              `shopconnect_client_geo_${firebaseUser.uid}`,
              JSON.stringify(freshCoords),
            );
          } catch {
            // ignore storage errors
          }
        }
      } catch {
        // Keep previously captured coordinates if GPS is denied/unavailable/timed out
      } finally {
        setLocatingGps(false);
      }

      // Group cart items by shop so each independent merchant gets their own order
      const byShop = new Map<string, typeof cartItems>();
      for (const item of cartItems) {
        const normShopId =
          item.product.shopId === 'shop_gorée_artisanat'
            ? 'shop_goree_artisanat'
            : sanitizeId(item.product.shopId);
        const list = byShop.get(normShopId) || [];
        list.push(item);
        byShop.set(normShopId, list);
      }

      const DEMO_SHOP_IDS = new Set([
        'shop_teranga_wax',
        'shop_almadies_tech',
        'shop_niayes_botanica',
        'shop_goree_artisanat',
      ]);

      // Pre-validate live Firestore stock & shop availability across ALL shops BEFORE initiating any payment
      const resolvedShopMap = new Map<string, Shop>();
      const stockSnapshots = new Map<string, { liveStock: number; liveSold: number }>();
      for (const [shopId, rawItems] of byShop.entries()) {
        if (rawItems.length > 20) {
          throw new Error('Maximum 20 articles différents par commande boutique.');
        }

        const cachedShop = shops.find((s) => s.id === shopId);
        if (cachedShop) {
          if (cachedShop.isActive === false) {
            throw new Error(`La boutique « ${cachedShop.name} » est actuellement indisponible.`);
          }
          if (cachedShop.isOpen === false) {
            throw new Error(`Boutique fermée : « ${cachedShop.name} » ne prend actuellement pas de commandes.`);
          }
          if (cachedShop.ownerId === firebaseUser.uid) {
            throw new Error(`Vous ne pouvez pas acheter dans votre propre boutique « ${cachedShop.name} ».`);
          }
          resolvedShopMap.set(shopId, cachedShop);
        } else if (!DEMO_SHOP_IDS.has(shopId)) {
          try {
            const shopSnap = await getDoc(doc(db, 'shops', shopId));
            if (!shopSnap.exists()) {
              throw new Error(`La boutique « ${rawItems[0].product.shopName} » est introuvable.`);
            }
            const liveShop = { ...(shopSnap.data() as Shop), id: shopSnap.id };
            if (liveShop.isActive === false) {
              throw new Error(`La boutique « ${liveShop.name} » est actuellement indisponible.`);
            }
            if (liveShop.isOpen === false) {
              throw new Error(`Boutique fermée : « ${liveShop.name} » ne prend actuellement pas de commandes.`);
            }
            if (liveShop.ownerId === firebaseUser.uid) {
              throw new Error(`Vous ne pouvez pas acheter dans votre propre boutique « ${liveShop.name} ».`);
            }
            resolvedShopMap.set(shopId, liveShop);
          } catch (shopErr) {
            if ((shopErr as { code?: string })?.code === 'permission-denied') {
              throw new Error(`La boutique « ${rawItems[0].product.shopName} » est actuellement indisponible.`);
            }
            throw shopErr;
          }
        }

        for (const item of rawItems) {
          if (!Number.isFinite(item.quantity) || Math.floor(item.quantity) < 1) {
            throw new Error(`Quantité invalide pour « ${item.product.title} ».`);
          }
          if (item.quantity > 50) {
            throw new Error(`Quantité maximale de 50 unités par article pour « ${item.product.title} ».`);
          }
          if (firestoreProductIds.has(item.product.id)) {
            let liveSnap = null;
            try {
              liveSnap = await getDoc(doc(db, 'products', item.product.id));
            } catch (fsErr) {
              logFirestoreError(fsErr, OperationType.GET, `products/${item.product.id}`);
              throw new Error(getFriendlyErrorMessage(fsErr, 'Impossible de vérifier le stock disponible.'));
            }
            if (liveSnap?.exists()) {
              const liveData = liveSnap.data();
              if (liveData.status === 'archived') {
                throw new Error(`Le produit « ${item.product.title} » n’est plus disponible à la vente.`);
              }
              const liveStock = Math.max(0, Number(liveData.stock ?? item.product.stock));
              const liveSold = Math.max(0, Number(liveData.soldCount ?? 0));
              if (liveStock < item.quantity) {
                throw new Error(
                  liveStock <= 0
                    ? `Le produit « ${item.product.title} » est en rupture de stock.`
                    : `Stock insuffisant pour « ${item.product.title} » (${liveStock} disponible(s)).`,
                );
              }
              stockSnapshots.set(item.product.id, { liveStock, liveSold });
            }
          } else if (item.product.stock < item.quantity) {
            throw new Error(
              item.product.stock <= 0
                ? `Le produit « ${item.product.title} » est en rupture de stock.`
                : `Stock insuffisant pour « ${item.product.title} » (${item.product.stock} disponible(s)).`,
            );
          }
        }
      }

      const idToken = await firebaseUser.getIdToken().catch(() => null);
      const createdOrders: {
        orderId: string;
        receiptCode: string;
        paymentId: string;
        providerRef: string;
        method: PaymentMethod;
        amount: number;
        shopName: string;
        shopOwnerId: string;
        merchantWavePhone: string;
        merchantWaveUrl: string | null;
        senderWaveMasked: string;
        mode: string;
        checkoutUrl: string | null;
        sessionId: string | null;
        paid: boolean;
        deliveryAddress: string;
        deliveryCity: string;
        deliveryLat?: number;
        deliveryLng?: number;
      }[] = [];

      try {
        for (const [shopId, items] of byShop.entries()) {
          const shop = resolvedShopMap.get(shopId);

        const shopSubtotal = items.reduce((s, i) => s + i.product.price * i.quantity, 0);
        const shopDelivery = shopSubtotal >= 50000 ? 0 : 1500;
        const shopTotal = shopSubtotal + shopDelivery;
        const shopCommission = Math.round(shopSubtotal * effectiveCommissionRate);
        const orderId = sanitizeId(`ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
        const receiptCode = generateUniqueOrderReceiptCode(orderId);
        const paymentId = sanitizeId(`pay_${orderId}`);

        // Call server payment API (COD), with static-host fallback
        const maskedWaveSender = '';
        let payData: {
          mode?: string;
          status?: 'pending' | 'succeeded';
          providerRef?: string;
          maskedAccount?: string;
          sessionId?: string | null;
          checkoutUrl?: string | null;
          error?: string;
        } = {};
        let useStaticFallback = !hasApiBackend();

        if (!useStaticFallback) {
          try {
            const payResp = await fetch(getApiUrl('/api/payments/initiate'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
              },
              body: JSON.stringify({
                orderId,
                amount: shopTotal,
                method: paymentMethod,
                phoneMasked: maskedWaveSender,
              }),
            });
            const ct = payResp.headers.get('content-type') || '';
            if (payResp.status === 404 || payResp.status === 405 || !ct.includes('application/json')) {
              useStaticFallback = true;
            } else {
              payData = (await payResp.json()) as typeof payData;
              if (!payResp.ok || !payData.providerRef) {
                throw new Error(payData.error || 'Échec d’initialisation du paiement');
              }
            }
          } catch (err) {
            if (err instanceof TypeError) {
              useStaticFallback = true;
            } else if (!useStaticFallback) {
              throw err;
            }
          }
        }

        if (useStaticFallback) {
          const fallbackRef = `SC-COD-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
          payData = {
            mode: 'cod',
            status: 'pending',
            providerRef: fallbackRef,
            sessionId: null,
            checkoutUrl: null,
            maskedAccount: 'Paiement à la livraison',
          };
        }

        const batch = writeBatch(db);

        const shopOwnerId = shop?.ownerId || items[0].product.ownerId;
        const shopName = shop?.name || items[0].product.shopName;
        const merchantWavePhone = getShopWavePhone(shop);
        const merchantWaveUrl = isSafeWaveUrl(shop?.waveBusinessUrl)
          ? shop!.waveBusinessUrl!.trim()
          : null;
        const safeApiCheckoutUrl = isSafeWaveUrl(payData.checkoutUrl)
          ? payData.checkoutUrl!.trim()
          : null;

        const orderRef = doc(db, 'orders', orderId);
        batch.set(orderRef, {
          id: orderId,
          receiptCode,
          buyerId: firebaseUser.uid,
          buyerName: cleanName,
          buyerPhone: cleanPhone,
          deliveryAddress: cleanAddr,
          deliveryCity: cleanCity,
          ...(effectiveCoords ? { deliveryLat: effectiveCoords.lat, deliveryLng: effectiveCoords.lng } : {}),
          shopId,
          shopOwnerId,
          shopName: clampStr(shopName || 'Boutique', 80),
          courierId: '',
          courierName: '',
          items: items.map((i) => ({
            productId: i.product.id,
            title: clampStr(i.product.title || 'Produit', 120),
            price: i.product.price,
            quantity: i.quantity,
            imageUrl: clampStr(i.product.imageUrl || '', 300),
          })),
          subtotal: shopSubtotal,
          deliveryFee: shopDelivery,
          commissionAmount: shopCommission,
          totalAmount: shopTotal,
          paymentMethod,
          paymentStatus: 'pending',
          paymentId,
          orderStatus: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const payDocRef = doc(db, 'payments', paymentId);
        batch.set(payDocRef, {
          id: paymentId,
          orderId,
          buyerId: firebaseUser.uid,
          shopId,
          shopOwnerId,
          method: paymentMethod,
          amount: shopTotal,
          commissionAmount: shopCommission,
          currency: 'XOF',
          providerRef: clampStr(payData.providerRef || `SC-${orderId.slice(-8).toUpperCase()}`, 120),
          maskedAccount: clampStr(payData.maskedAccount || '', 40),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Automatic stock decrement on persisted Firestore products using validated live server values
        for (const item of items) {
          const snap = stockSnapshots.get(item.product.id);
          if (snap) {
            const soldDelta = Math.min(50, Math.max(1, Math.floor(item.quantity)));
            const newStock = Math.max(0, snap.liveStock - soldDelta);
            batch.update(doc(db, 'products', item.product.id), {
              stock: newStock,
              soldCount: snap.liveSold + soldDelta,
              status: newStock === 0 ? 'out_of_stock' : 'active',
              lastOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Real-time notification to merchant
        const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          recipientId: shopOwnerId,
          senderId: firebaseUser.uid,
          orderId,
          title: 'Nouvelle commande reçue',
          body: clampStr(
            `${cleanName} a commandé pour ${formatXOF(shopTotal)} (${PAYMENT_METHOD_LABELS[paymentMethod].label}).`,
            300,
          ),
          type: 'order',
          linkTab: 'profil',
          read: false,
          createdAt: serverTimestamp(),
        });

        try {
          await batch.commit();
        } catch (fsErr) {
          logFirestoreError(fsErr, OperationType.WRITE, `orders/${orderId}`);
          throw new Error(
            getFriendlyErrorMessage(
              fsErr,
              'Assurez-vous que la boutique est active dans la base pour finaliser la commande.',
            ),
          );
        }
        for (const item of items) {
          removeFromCart(item.product.id);
        }
        createdOrders.push({
          orderId,
          receiptCode,
          paymentId,
          providerRef: payData.providerRef || `SC-${orderId.slice(-8).toUpperCase()}`,
          method: paymentMethod,
          amount: shopTotal,
          shopName: shopName || 'Boutique',
          shopOwnerId,
          merchantWavePhone,
          merchantWaveUrl,
          senderWaveMasked: maskedWaveSender,
          mode: payData.mode || 'cod',
          checkoutUrl: safeApiCheckoutUrl,
          sessionId: payData.sessionId || null,
          paid: false,
          deliveryAddress: cleanAddr,
          deliveryCity: cleanCity,
          deliveryLat: effectiveCoords?.lat,
          deliveryLng: effectiveCoords?.lng,
        });
        }
      } catch (loopErr) {
        if (createdOrders.length > 0) {
          setConfirmedOrders(createdOrders);
          notifyToast(
            `${createdOrders.length} commande(s) enregistrée(s), mais une boutique n’a pas pu être validée (articles conservés dans le panier).`,
            'error',
          );
          return;
        }
        throw loopErr;
      }

      setConfirmedOrders(createdOrders);
      notifyToast(
        createdOrders.length > 1
          ? `${createdOrders.length} commandes confirmées !`
          : 'Commande confirmée avec succès !',
        'success',
      );
    } catch (err) {
      notifyToast(
        getFriendlyErrorMessage(err, 'Impossible de finaliser la commande.'),
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Panier et validation de commande"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 h-[100dvh] flex flex-col border-l border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <ShoppingBag className="w-5 h-5 text-emerald-600 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              Panier & Validation
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              · {cartItems.reduce((s, i) => s + i.quantity, 0)} article(s)
            </span>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Fermer le panier"
            className="glass-icon-btn h-10 w-10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
          {firebaseUser && !canBuy ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                Compte temporairement désactivé
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Réactivez votre compte depuis l’onglet Profil pour passer de nouvelles commandes.
              </p>
            </div>
          ) : confirmedOrders.length > 0 ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {confirmedOrders.length > 1
                  ? `${confirmedOrders.length} commandes confirmées`
                  : 'Commande confirmée'}
              </h3>

              <div className="space-y-3 text-left">
                {confirmedOrders.map((ord) => (
                  <div
                    key={ord.orderId}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {ord.shopName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                          Reçu : {ord.receiptCode} · Réf : {ord.providerRef}
                        </p>
                      </div>
                      <span className="text-xs font-mono-num font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                        {formatXOF(ord.amount)}
                      </span>
                    </div>
                    {ord.method === 'wave' ? (
                      <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/40 p-3 space-y-2.5">
                        <div className="flex items-center gap-2 text-xs font-bold text-sky-900 dark:text-sky-200">
                          <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
                          <span>Envoyez le paiement Wave au vendeur</span>
                        </div>
                        {ord.merchantWavePhone ? (
                          <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-lg px-3 py-2 border border-sky-200/80 dark:border-sky-900">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase text-slate-500">
                                Numéro Wave
                              </p>
                              <p className="text-sm font-mono-num font-extrabold text-slate-900 dark:text-slate-100 truncate">
                                {formatWavePhoneDisplay(ord.merchantWavePhone)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopy(
                                  `phone_${ord.orderId}`,
                                  getWavePhoneDigits(ord.merchantWavePhone) || ord.merchantWavePhone,
                                  'Numéro Wave',
                                )
                              }
                              className="min-h-[34px] px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                            >
                              {copiedKey === `phone_${ord.orderId}` ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedKey === `phone_${ord.orderId}` ? 'Copié' : 'Copier'}
                            </button>
                          </div>
                        ) : (
                          <p className="text-xs text-amber-800 dark:text-amber-300">
                            Numéro Wave non renseigné par cette boutique. Contactez le vendeur dans Messages ou payez à la livraison.
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-lg px-3 py-2 border border-sky-200/80 dark:border-sky-900">
                          <div>
                            <p className="text-[10px] font-semibold uppercase text-slate-500">
                              Montant exact
                            </p>
                            <p className="text-sm font-mono-num font-extrabold text-emerald-700 dark:text-emerald-400">
                              {formatXOF(ord.amount)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(
                                `amt_${ord.orderId}`,
                                String(Math.round(ord.amount)),
                                'Montant',
                              )
                            }
                            className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                          >
                            {copiedKey === `amt_${ord.orderId}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            Copier
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(ord.checkoutUrl || ord.merchantWaveUrl) && (
                            <a
                              href={ord.checkoutUrl || ord.merchantWaveUrl || '#'}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 min-h-[38px] px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Ouvrir Wave
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={
                              Boolean(waveNotifiedOrderIds[ord.orderId]) ||
                              notifyingOrderId === ord.orderId
                            }
                            onClick={() => void handleNotifyWaveSent(ord)}
                            className="flex-1 min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-65"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {waveNotifiedOrderIds[ord.orderId]
                              ? 'Vendeur prévenu'
                              : notifyingOrderId === ord.orderId
                                ? 'Envoi...'
                                : 'J’ai envoyé par Wave'}
                          </button>
                        </div>
                        <p className="text-[11px] text-sky-900/80 dark:text-sky-300/80">
                          Le paiement restera « En attente » jusqu’à confirmation de réception par le vendeur.
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Paiement à la livraison enregistré pour cette boutique.
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="text-left">
                <ClientLocationQrCard
                  compact
                  orderId={confirmedOrders[0].orderId}
                  title="QR Code sécurisé de la commande"
                  subtitle="Scannez pour retrouver la commande et l’itinéraire après vérification des droits."
                  lat={confirmedOrders[0].deliveryLat}
                  lng={confirmedOrders[0].deliveryLng}
                  address={confirmedOrders[0].deliveryAddress}
                  city={confirmedOrders[0].deliveryCity}
                />
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Suivez l’expédition en temps réel depuis votre espace Commandes dans l’onglet Profil.
              </p>
              <div className="pt-2 flex gap-3 justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedOrders([]);
                    setIsCartOpen(false);
                    setActiveTab('profil');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  Suivre ma commande
                </button>
              </div>
            </div>
          ) : cartItems.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Votre panier est vide
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Parcourez le fil d’accueil ou recherchez des boutiques sénégalaises pour commander.
              </p>
            </div>
          ) : (
            <>
              {/* Cart Items */}
              <div className="space-y-3">
                {cartItems.map(({ product, quantity }) => (
                  <div
                    key={product.id}
                    className="flex gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                  >
                    <img
                      src={
                        failedThumbs[product.id]
                          ? DEFAULT_PRODUCT_PLACEHOLDER
                          : resolveMediaUrl(product.imageUrl, DEFAULT_PRODUCT_PLACEHOLDER)
                      }
                      alt={product.title}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedThumbs((prev) => ({ ...prev, [product.id]: true }))}
                      className="w-16 h-16 sm:w-18 sm:h-18 rounded-lg object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {product.shopName}
                      </p>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {product.title}
                      </h4>
                      <p className="text-sm font-mono-num font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                        {formatXOF(product.price * quantity)}
                      </p>
                      <div className="flex items-center justify-between mt-2">
                        <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900">
                          <button
                            type="button"
                            onClick={() => updateCartQty(product.id, quantity - 1)}
                            aria-label="Diminuer la quantité"
                            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-l-lg"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 text-xs font-mono-num font-semibold">{quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(product.id, quantity + 1)}
                            aria-label="Augmenter la quantité"
                            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-r-lg"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(product.id)}
                          aria-label="Supprimer l'article"
                          className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Delivery & Senegal Payment Form */}
              <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Adresse de livraison
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="Nom du destinataire"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="tel"
                    required
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    placeholder="Téléphone (+221...)"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={deliveryCity}
                    onChange={(e) => setDeliveryCity(e.target.value)}
                    placeholder="Ville (Dakar, Thiès...)"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Quartier, rue, repère..."
                    className="sm:col-span-2 w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      {deliveryCoords
                        ? `GPS (${deliveryCoords.lat.toFixed(4)}, ${deliveryCoords.lng.toFixed(4)}) · actualisé au paiement`
                        : 'GPS actualisé automatiquement lors du paiement'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={locatingGps || submitting}
                    onClick={async () => {
                      setLocatingGps(true);
                      try {
                        const coords = await requestBrowserLocation();
                        setDeliveryCoords(coords);
                        if (firebaseUser?.uid) {
                          try {
                            localStorage.setItem(
                              `shopconnect_client_geo_${firebaseUser.uid}`,
                              JSON.stringify(coords),
                            );
                          } catch {
                            // ignore
                          }
                        }
                        notifyToast('Position GPS ajoutée à la livraison', 'success');
                      } catch (err) {
                        notifyToast(
                          err instanceof Error ? err.message : 'Position GPS indisponible',
                          'error',
                        );
                      } finally {
                        setLocatingGps(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    {locatingGps ? 'Détection...' : deliveryCoords ? 'Actualiser GPS' : 'Ma position GPS'}
                  </button>
                </div>

                <div className="pt-2 space-y-2.5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Moyen de paiement
                  </h3>
                  <div className="w-full flex items-center justify-between p-3 rounded-xl border border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 text-left">
                    <div className="flex items-center gap-3 min-w-0">
                      <Truck className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {PAYMENT_METHOD_LABELS.cod.label}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {PAYMENT_METHOD_LABELS.cod.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="w-4 h-4 rounded-full border-2 border-emerald-600 flex items-center justify-center shrink-0">
                      <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    </span>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>

        {canBuy && confirmedOrders.length === 0 && cartItems.length > 0 && (
          <div className="p-4 sm:p-6 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3 shrink-0">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Sous-total</span>
                <span className="font-mono-num">{formatXOF(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Livraison express</span>
                <span className="font-mono-num">{deliveryFee === 0 ? 'Gratuite' : formatXOF(deliveryFee)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900 dark:text-slate-100 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                <span>Total à payer</span>
                <span className="font-mono-num text-emerald-600 dark:text-emerald-400">{formatXOF(totalAmount)}</span>
              </div>
            </div>
            <button
              type="submit"
              form="checkout-form"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition-colors disabled:opacity-60"
            >
              {locatingGps && submitting
                ? 'Actualisation GPS...'
                : submitting
                  ? 'Confirmation en cours...'
                  : `Confirmer la commande (${formatXOF(totalAmount)})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
