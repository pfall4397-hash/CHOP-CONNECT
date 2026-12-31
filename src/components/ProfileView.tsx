import React, { useEffect, useMemo, useState } from 'react';
import {
  User as UserIcon,
  ShoppingBag,
  Store,
  Bell,
  LogOut,
  Sun,
  Moon,
  Check,
  AlertCircle,
  Truck,
  Settings,
  Lock,
  CreditCard,
  Ban,
  Download,
  MailCheck,
  Trash2,
  Camera,
  Mic,
  Phone,
  QrCode,
  MapPin,
  ShieldCheck,
  MessageSquare,
  ArrowLeft,
  Clock,
  RefreshCw,
  UserX,
  Users,
  ShieldAlert,
  Play,
  Wrench,
  Mail,
  ChevronDown,
  ChevronRight,
  Smartphone,
  Copy,
  ExternalLink,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { AccountCategory, NotificationItem, Order, PaymentMethod, RoleChangeRequest } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_SHOP_PLACEHOLDER,
  formatRelativeDate,
  formatXOF,
  getFriendlyErrorMessage,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';
import {
  REGION_NAMES,
  getDepartments,
  getCommunes,
  getQuartiers,
  inferRegionFromCity,
} from '../data/senegalLocations';
import {
  addManualPhonesToHashes,
  clearContactMatchData,
  hasContactMatchConsent,
  pickAndHashContacts,
  saveContactMatchConsent,
  supportsContactPickerApi,
} from '../utils/contactMatch';
import { MerchantDashboard } from './MerchantDashboard';
import { SubscriptionView } from './SubscriptionView';
import { AdminDashboard } from './AdminDashboard';
import { ClientLocationQrCard, requestBrowserLocation } from './ClientLocationQrCard';
import { ServiceAccountCard } from './ServiceAccountCard';
import { ShopSettingsCard } from './ShopSettingsCard';
import { SwipeableNotificationRow } from './SwipeableNotificationRow';
import type { GeoCoords } from './ClientLocationQrCard';
import {
  isAppleDevice,
  probeMediaPermission,
  querySinglePermission,
  type PermissionStatusState,
} from '../utils/mediaPermissions';
import {
  copyTextToClipboard,
  formatWavePhoneDisplay,
  getShopWavePhone,
  getWavePhoneDigits,
  isSafeWaveUrl,
  maskWavePhone,
} from '../utils/wave';

export function ProfileView() {
  const {
    firebaseUser,
    userProfile,
    myShop,
    shops,
    isAdmin,
    canPublish,
    canBuy,
    theme,
    setThemeMode,
    userPreferences,
    updateUserPreferences,
    orders,
    hasMoreOrders,
    loadingMoreOrders,
    loadMoreOrders,
    notifications,
    conversations,
    cartItems,
    clearCart,
    logout,
    resetPassword,
    resendEmailVerification,
    reloadUserVerification,
    setIsAuthModalOpen,
    updateUserProfile,
    uploadMediaFile,
    setActiveTab,
    setSelectedShopView,
    notifyToast,
    merchantSubscription,
    freeLaunchMode,
    profileSubTabRequest,
    clearProfileSubTabRequest,
    notificationPermission,
    notificationPrefs,
    requestNotificationPermission,
    updateNotificationPrefs,
    matchedContactHashes,
    refreshMatchedContactHashes,
    deactivateAccount,
    reactivateAccount,
    permanentlyDeleteAccount,
  } = useApp();

  const [subTab, setSubTab] = useState<'hub' | 'account' | 'orders' | 'courier' | 'merchant' | 'subscription' | 'upgrade' | 'admin' | 'notifications' | 'settings'>('hub');
  const [roleRequests, setRoleRequests] = useState<RoleChangeRequest[]>([]);
  const [requestShopName, setRequestShopName] = useState('');
  const [requestMotivation, setRequestMotivation] = useState('');
  const [submittingRoleReq, setSubmittingRoleReq] = useState(false);
  const [notifyingWaveOrderId, setNotifyingWaveOrderId] = useState<string | null>(null);
  const [waveNotifiedOrderIds, setWaveNotifiedOrderIds] = useState<Record<string, boolean>>({});
  const [copiedWaveOrderId, setCopiedWaveOrderId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(userProfile?.displayName || firebaseUser?.displayName || '');
  const [firstName, setFirstName] = useState(userProfile?.firstName || '');
  const [lastName, setLastName] = useState(userProfile?.lastName || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [city, setCity] = useState(userProfile?.city || 'Dakar');
  const [region, setRegion] = useState(userProfile?.region || inferRegionFromCity(userProfile?.city || 'Dakar') || 'Dakar');
  const [department, setDepartment] = useState(userProfile?.department || '');
  const [commune, setCommune] = useState(userProfile?.commune || '');
  const [quartier, setQuartier] = useState(userProfile?.quartier || '');
  const [address, setAddress] = useState(userProfile?.address || '');
  const [hasExistingService, setHasExistingService] = useState(false);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [disputeOrder, setDisputeOrder] = useState<Order | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);
  const [contactConsent, setContactConsent] = useState<boolean>(() => hasContactMatchConsent());
  const [contactBusy, setContactBusy] = useState(false);
  const [showManualPhones, setShowManualPhones] = useState(false);
  const [manualPhonesInput, setManualPhonesInput] = useState('');
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [accountActionBusy, setAccountActionBusy] = useState<'deactivate' | 'reactivate' | 'delete' | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [clientGeo, setClientGeo] = useState<GeoCoords | null>(null);
  const [locatingClient, setLocatingClient] = useState(false);
  const [openOrderQrIds, setOpenOrderQrIds] = useState<Record<string, boolean>>({});
  const [updatingOrderGeoId, setUpdatingOrderGeoId] = useState<string | null>(null);
  const [courierBusyOrderId, setCourierBusyOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [confirmingPaymentOrderId, setConfirmingPaymentOrderId] = useState<string | null>(null);
  const [openPostDeliveryPayId, setOpenPostDeliveryPayId] = useState<string | null>(null);
  const [deletingNotifId, setDeletingNotifId] = useState<string | null>(null);
  const [permStates, setPermStates] = useState<{
    camera: PermissionStatusState;
    microphone: PermissionStatusState;
    geolocation: PermissionStatusState;
  }>({
    camera: 'unknown',
    microphone: 'unknown',
    geolocation: 'unknown',
  });
  const [permBusy, setPermBusy] = useState<'all' | 'camera' | 'microphone' | 'geolocation' | 'notifications' | null>(null);

  useEffect(() => {
    if (subTab !== 'settings') return;
    let active = true;
    Promise.all([
      querySinglePermission('camera'),
      querySinglePermission('microphone'),
      querySinglePermission('geolocation'),
    ]).then(([camera, microphone, geolocation]) => {
      if (!active) return;
      setPermStates({ camera, microphone, geolocation });
    });
    return () => {
      active = false;
    };
  }, [subTab]);

  useEffect(() => {
    if (!firebaseUser?.uid) {
      setClientGeo(null);
      return;
    }
    try {
      const saved = localStorage.getItem(`shopconnect_client_geo_${firebaseUser.uid}`);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<GeoCoords>;
        if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
          setClientGeo({ lat: parsed.lat, lng: parsed.lng });
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setClientGeo(null);
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (userProfile) {
      const full = userProfile.displayName || firebaseUser?.displayName || '';
      const nameParts = full.trim().split(/\s+/).filter(Boolean);
      setDisplayName(full);
      setFirstName(userProfile.firstName || nameParts[0] || '');
      setLastName(userProfile.lastName || nameParts.slice(1).join(' ') || '');
      setPhone(userProfile.phone || '');
      const nextCity = userProfile.city || 'Dakar';
      setCity(nextCity);
      setRegion(userProfile.region || inferRegionFromCity(nextCity) || 'Dakar');
      setDepartment(userProfile.department || '');
      setCommune(userProfile.commune || '');
      setQuartier(userProfile.quartier || '');
      setAddress(userProfile.address || '');
      if (typeof userProfile.lat === 'number' && typeof userProfile.lng === 'number') {
        setClientGeo({ lat: userProfile.lat, lng: userProfile.lng });
      }
    }
  }, [userProfile, firebaseUser]);

  useEffect(() => {
    if (!firebaseUser?.uid || myShop) {
      setHasExistingService(false);
      return;
    }
    let cancelled = false;
    getDocs(query(collection(db, 'services'), where('ownerId', '==', firebaseUser.uid), limit(1)))
      .then((snap) => {
        if (!cancelled) setHasExistingService(!snap.empty);
      })
      .catch(() => {
        // optional legacy check
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, myShop]);

  useEffect(() => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified || userProfile?.role !== 'client') {
      setRoleRequests([]);
      return;
    }
    const q = query(collection(db, 'roleRequests'), where('userId', '==', firebaseUser.uid));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as RoleChangeRequest), id: d.id }))
          .sort((a, b) => {
            const ta = (a.createdAt as { toMillis?: () => number } | null)?.toMillis?.() || 0;
            const tb = (b.createdAt as { toMillis?: () => number } | null)?.toMillis?.() || 0;
            return tb - ta;
          });
        setRoleRequests(list);
      },
      (err) => {
        console.warn('Lecture demandes de rôle:', err.message);
      },
    );
  }, [firebaseUser?.uid, firebaseUser?.emailVerified, userProfile?.role]);

  useEffect(() => {
    if (!profileSubTabRequest) return;
    if (profileSubTabRequest === 'dashboard') {
      setSubTab('merchant');
    } else {
      setSubTab(profileSubTabRequest);
    }
    clearProfileSubTabRequest();
  }, [profileSubTabRequest, clearProfileSubTabRequest]);

  useEffect(() => {
    if (!userProfile) return;
    if (subTab === 'admin' && !isAdmin) {
      setSubTab('hub');
    } else if (subTab === 'upgrade' && userProfile.role !== 'client') {
      setSubTab('merchant');
    }
  }, [subTab, isAdmin, userProfile]);

  const rawAccountPhotoUrl = userProfile?.photoUrl || firebaseUser?.photoURL || '';
  useEffect(() => {
    setAvatarFailed(false);
  }, [rawAccountPhotoUrl]);

  const myPurchases = useMemo(() => {
    if (!firebaseUser) return [];
    return orders.filter((o) => o.buyerId === firebaseUser.uid && !o.hiddenByBuyer);
  }, [orders, firebaseUser]);

  const myDeliveries = useMemo(() => {
    if (!firebaseUser) return [];
    return orders.filter((o) => o.courierId === firebaseUser.uid);
  }, [orders, firebaseUser]);

  const receivedOrdersCount = useMemo(() => {
    if (!myShop || !firebaseUser) return 0;
    return orders.filter(
      (o) => o.shopId === myShop.id && o.shopOwnerId === firebaseUser.uid && !o.hiddenByMerchant,
    ).length;
  }, [orders, myShop, firebaseUser]);

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <img
          src="./pwa-192x192.png"
          alt="SHOP CONNECT"
          className="w-16 h-16 rounded-2xl object-cover mx-auto shadow-md"
        />
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Votre espace SHOP CONNECT
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Connectez-vous pour gérer votre profil, suivre vos commandes, accéder à votre tableau de bord commerçant ou administrer vos boutiques.
        </p>
        <button
          type="button"
          onClick={() => setIsAuthModalOpen(true)}
          className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
        >
          Se connecter / Créer un compte
        </button>
      </div>
    );
  }

  const handleSubmitRoleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (userProfile?.role !== 'client') return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’envoyer une demande.', 'info');
      return;
    }
    const cleanShop = clampStr(requestShopName, 80);
    const cleanMotivation = clampStr(requestMotivation, 500);
    if (cleanShop.length < 2 || cleanMotivation.length < 5) {
      notifyToast('Indiquez le nom de votre boutique (2+ car.) et votre motivation (5+ car.).', 'error');
      return;
    }
    if (roleRequests.some((r) => r.status === 'pending')) {
      notifyToast('Vous avez déjà une demande en attente de validation.', 'info');
      return;
    }
    setSubmittingRoleReq(true);
    const reqId = sanitizeId(`rreq_${firebaseUser.uid.slice(0, 10)}_${Date.now().toString(36)}`);
    try {
      await setDoc(doc(db, 'roleRequests', reqId), {
        id: reqId,
        userId: firebaseUser.uid,
        userName: clampStr(userProfile.displayName || firebaseUser.displayName || 'Client', 80) || 'Client',
        userEmail: clampStr(firebaseUser.email || '', 120),
        currentRole: 'client',
        requestedRole: 'merchant',
        shopName: cleanShop,
        motivation: cleanMotivation,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRequestShopName('');
      setRequestMotivation('');
      notifyToast('Votre demande pour devenir commerçant a été transmise à l’administration.', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’envoyer la demande.'), 'error');
      logFirestoreError(err, OperationType.CREATE, `roleRequests/${reqId}`);
    } finally {
      setSubmittingRoleReq(false);
    }
  };

  const handleCancelRoleRequest = async (reqId: string) => {
    try {
      await deleteDoc(doc(db, 'roleRequests', reqId));
      notifyToast('Demande annulée', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’annuler la demande.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `roleRequests/${reqId}`);
    }
  };

  const effectiveCategory: AccountCategory | null =
    userProfile?.accountCategory || (myShop ? 'commerce' : hasExistingService ? 'services' : null);

  const handleSelectAccountCategory = async (category: AccountCategory) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de choisir votre catégorie.', 'info');
      return;
    }
    if (effectiveCategory) {
      notifyToast('La catégorie de compte est définitive et ne peut pas être modifiée.', 'info');
      return;
    }
    setCategoryBusy(true);
    try {
      await updateUserProfile({ accountCategory: category });
      notifyToast(
        category === 'commerce'
          ? 'Catégorie COMMERCE activée sur votre compte.'
          : 'Catégorie SERVICES activée sur votre compte.',
        'success',
      );
    } finally {
      setCategoryBusy(false);
    }
  };

  const handleRefreshProfileGps = async () => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’actualiser votre position.', 'info');
      return;
    }
    setLocatingClient(true);
    try {
      const coords = await requestBrowserLocation();
      setClientGeo(coords);
      try {
        localStorage.setItem(`shopconnect_client_geo_${firebaseUser.uid}`, JSON.stringify(coords));
      } catch {
        // ignore storage errors
      }
      await updateUserProfile({
        lat: Number(coords.lat.toFixed(6)),
        lng: Number(coords.lng.toFixed(6)),
      });
      notifyToast('Localisation GPS actualisée et enregistrée !', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : 'Localisation impossible', 'error');
    } finally {
      setLocatingClient(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier votre profil.', 'info');
      return;
    }
    const cleanFirst = clampStr(firstName, 60);
    const cleanLast = clampStr(lastName, 60);
    const combined = clampStr(`${cleanFirst} ${cleanLast}`.trim(), 80);
    const cleanName = clampStr(displayName, 80) || combined;
    if (!cleanName) {
      notifyToast('Le nom complet est obligatoire.', 'error');
      return;
    }
    const derivedCity = clampStr(commune || department || city || region, 80) || 'Dakar';
    await updateUserProfile({
      displayName: cleanName,
      ...(cleanFirst ? { firstName: cleanFirst } : {}),
      ...(cleanLast ? { lastName: cleanLast } : {}),
      phone,
      city: derivedCity,
      region: clampStr(region, 80),
      department: clampStr(department, 80),
      commune: clampStr(commune, 80),
      quartier: clampStr(quartier, 100),
      address,
      ...(clientGeo ? { lat: Number(clientGeo.lat.toFixed(6)), lng: Number(clientGeo.lng.toFixed(6)) } : {}),
      themePreference: theme,
    });
  };

  const handleCancelOrder = async (order: Order) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer vos commandes.', 'info');
      return;
    }
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        orderStatus: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      notifyToast('Commande annulée', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’annuler cette commande.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleDeleteDeliveredOrder = async (order: Order) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer vos commandes.', 'info');
      setConfirmDeleteOrderId(null);
      return;
    }
    if (order.orderStatus !== 'delivered' && order.orderStatus !== 'refunded') return;
    setDeletingOrderId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        hiddenByBuyer: true,
        updatedAt: serverTimestamp(),
      });
      setConfirmDeleteOrderId(null);
      notifyToast(
        order.orderStatus === 'refunded'
          ? 'Commande remboursée supprimée de votre liste'
          : 'Commande reçue supprimée de votre liste',
        'info',
      );
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer cette commande.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setDeletingOrderId(null);
    }
  };

  const handleConfirmPayment = async (order: Order) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de confirmer un paiement.', 'info');
      return;
    }
    if (order.orderStatus !== 'delivered') {
      notifyToast('La confirmation du paiement est disponible après la livraison.', 'info');
      return;
    }
    setConfirmingPaymentOrderId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        paymentStatus: 'paid',
        updatedAt: serverTimestamp(),
      });

      const candidatePaymentId = order.paymentId || sanitizeId(`pay_${order.id}`);
      const paySnap = await getDoc(doc(db, 'payments', candidatePaymentId)).catch(() => null);
      if (paySnap?.exists()) {
        const payStatus = paySnap.data()?.status;
        if (payStatus === 'pending' || payStatus === 'failed') {
          batch.update(paySnap.ref, {
            status: 'succeeded',
            updatedAt: serverTimestamp(),
          });
        }
      }

      const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientId: order.shopOwnerId,
        senderId: firebaseUser.uid,
        orderId: order.id,
        title: `Paiement confirmé · #${order.id.slice(-8)}`,
        body: clampStr(
          `${order.buyerName} a confirmé avoir payé ${formatXOF(order.totalAmount)} (${PAYMENT_METHOD_LABELS[order.paymentMethod]?.label || order.paymentMethod}).`,
          300,
        ),
        type: 'payment',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setOpenPostDeliveryPayId(null);
      notifyToast('Paiement confirmé et enregistré !', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de confirmer le paiement.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setConfirmingPaymentOrderId(null);
    }
  };

  const handleNotifyOrderWaveSent = async (order: Order) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de prévenir le vendeur.', 'info');
      return;
    }
    setNotifyingWaveOrderId(order.id);
    try {
      const batch = writeBatch(db);
      const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const maskedSender = order.buyerPhone ? maskWavePhone(order.buyerPhone) : '';
      const senderSuffix = maskedSender ? ` (${maskedSender})` : '';
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientId: order.shopOwnerId,
        senderId: firebaseUser.uid,
        orderId: order.id,
        title: `Paiement Wave envoyé · #${order.id.slice(-8)}`,
        body: clampStr(
          `${order.buyerName}${senderSuffix} indique avoir envoyé ${formatXOF(order.totalAmount)} par Wave. Vérifiez votre compte Wave puis marquez la commande comme payée.`,
          300,
        ),
        type: 'payment',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setWaveNotifiedOrderIds((prev) => ({ ...prev, [order.id]: true }));
      notifyToast('Le vendeur a été prévenu ! Il confirmera dès réception.', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de prévenir le vendeur.'), 'error');
    } finally {
      setNotifyingWaveOrderId(null);
    }
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant d’ouvrir une réclamation.', 'info');
      return;
    }
    const cleanReason = clampStr(disputeReason, 500);
    if (!disputeOrder || cleanReason.length < 3) {
      notifyToast('Décrivez le motif de la réclamation (au moins 3 caractères).', 'error');
      return;
    }
    try {
      const repId = sanitizeId(`rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', disputeOrder.id), {
        orderStatus: 'disputed',
        disputeReason: cleanReason,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'reports', repId), {
        id: repId,
        reporterId: firebaseUser.uid,
        targetType: 'order',
        targetId: disputeOrder.id,
        reason: cleanReason,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setDisputeOrder(null);
      setDisputeReason('');
      notifyToast('Réclamation enregistrée et transmise', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’enregistrer la réclamation.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${disputeOrder.id}`);
    }
  };

  const markNotifRead = async (notif: NotificationItem) => {
    if (firebaseUser.emailVerified && !notif.read) {
      try {
        await updateDoc(doc(db, 'notifications', notif.id), { read: true });
      } catch {
        // ignore read sync error
      }
    }
    if (notif.targetShopId) {
      const targetShop = shops.find((s) => s.id === notif.targetShopId);
      if (targetShop) {
        setSelectedShopView(targetShop);
        return;
      }
    }
    const link = notif.linkTab as string | undefined;
    if (notif.type === 'message' || notif.targetConversationId || link === 'messages') {
      setActiveTab('messages');
      return;
    }
    if (notif.orderId) {
      setSubTab(notif.title?.toLowerCase().includes('reçue') ? 'merchant' : 'orders');
      return;
    }
    if (notif.targetProductId) {
      setActiveTab('accueil');
      window.setTimeout(() => {
        document.getElementById(`product-${notif.targetProductId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 250);
      return;
    }
    if (notif.linkTab === 'publier') {
      setActiveTab(canPublish ? 'publier' : 'profil');
    } else if (
      notif.linkTab === 'accueil' ||
      notif.linkTab === 'recherche' ||
      notif.linkTab === 'messages' ||
      notif.linkTab === 'profil'
    ) {
      setActiveTab(notif.linkTab);
    }
  };

  const formatNotifDateTime = (ts: unknown): string => {
    try {
      let ms = 0;
      if (typeof ts === 'number') {
        ms = ts;
      } else if (typeof ts === 'string') {
        ms = Date.parse(ts);
      } else if (ts && typeof ts === 'object') {
        const obj = ts as { toMillis?: () => number; toDate?: () => Date; seconds?: unknown };
        if (typeof obj.toMillis === 'function') {
          ms = obj.toMillis();
        } else if (typeof obj.toDate === 'function') {
          ms = obj.toDate().getTime();
        } else if (typeof obj.seconds === 'number') {
          ms = obj.seconds * 1000;
        }
      }
      if (!ms || Number.isNaN(ms)) return '';
      return new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms));
    } catch {
      return '';
    }
  };

  const handleDeleteNotification = async (id: string) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de supprimer une notification.', 'info');
      return;
    }
    setDeletingNotifId(id);
    try {
      await deleteDoc(doc(db, 'notifications', id));
      notifyToast('Notification supprimée', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer la notification.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    } finally {
      setDeletingNotifId(null);
    }
  };

  const accountPhotoUrl = avatarFailed ? '' : resolveMediaUrl(rawAccountPhotoUrl, '');

  const handleProfilePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier votre photo.', 'info');
      e.target.value = '';
      return;
    }
    setUploadingAvatar(true);
    try {
      const { url } = await uploadMediaFile(file);
      const cleanUrl = clampStr(url, 300);
      await updateUserProfile({ photoUrl: cleanUrl });
      if (myShop && (!myShop.logoUrl || myShop.logoUrl === DEFAULT_SHOP_PLACEHOLDER)) {
        await updateDoc(doc(db, 'shops', myShop.id), {
          logoUrl: cleanUrl,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Erreur téléversement photo'), 'error');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const isDeactivated = userProfile?.accountStatus === 'deactivated';
  const availableDepartments = getDepartments(region);
  const availableCommunes = getCommunes(region, department);
  const availableQuartiers = getQuartiers(region, department, commune);

  const subPageTitle =
    subTab === 'orders'
      ? `Commandes (${myPurchases.length})`
      : subTab === 'merchant'
        ? 'Tableau de bord'
        : subTab === 'courier'
          ? `Livraisons (${receivedOrdersCount + myDeliveries.length})`
          : subTab === 'subscription'
            ? freeLaunchMode
              ? 'Gratuit (Lancement)'
              : 'Abonnement'
            : subTab === 'account'
              ? 'Mon profil'
              : subTab === 'settings'
                ? 'Paramètres'
                : subTab === 'notifications'
                  ? 'Notifications'
                  : subTab === 'admin'
                    ? 'Administration'
                    : subTab === 'upgrade'
                      ? 'Devenir commerçant'
                      : 'Profil';

  const hasUnreadNotifs = notifications.some((n) => !n.read);
  const subNeedsAttention =
    !freeLaunchMode && Boolean(merchantSubscription?.access && !merchantSubscription.access.allowed);

  return (
    <div className="space-y-5">
      {/* Deactivated Account Banner */}
      {isDeactivated && (
        <section className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              Votre compte est temporairement désactivé
            </p>
            <p className="text-xs text-amber-800/90 dark:text-amber-300/90">
              Votre boutique et vos publications sont masquées jusqu’à votre réactivation.
            </p>
          </div>
          <button
            type="button"
            disabled={accountActionBusy !== null}
            onClick={async () => {
              setAccountActionBusy('reactivate');
              try {
                await reactivateAccount();
              } finally {
                setAccountActionBusy(null);
              }
            }}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${accountActionBusy === 'reactivate' ? 'animate-spin' : ''}`} />
            Réactiver mon compte
          </button>
        </section>
      )}

      {/* Subpage Back Bar (hidden on main Hub) */}
      {subTab !== 'hub' && subTab !== 'admin' && (
        <div className="flex items-center justify-between gap-3 pb-1 border-b border-slate-200/70 dark:border-slate-800/70">
          <button
            type="button"
            onClick={() => setSubTab('hub')}
            className="min-h-[40px] px-3.5 py-2 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour
          </button>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
            {subPageTitle}
          </h2>
          <div className="w-[82px] shrink-0" aria-hidden="true" />
        </div>
      )}

      {!firebaseUser.emailVerified && (
        <section className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-2xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                Vérifiez votre adresse e-mail pour activer toutes les actions
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90">
                Confirmez {firebaseUser.email} via le lien de confirmation envoyé par Firebase.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={securityBusy}
                onClick={async () => {
                  setSecurityBusy(true);
                  try {
                    await reloadUserVerification();
                  } catch (err) {
                    notifyToast(getFriendlyErrorMessage(err, 'Vérification impossible'), 'error');
                  } finally {
                    setSecurityBusy(false);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                J’ai vérifié le lien
              </button>
              <button
                type="button"
                disabled={securityBusy}
                onClick={async () => {
                  setSecurityBusy(true);
                  try {
                    await resendEmailVerification();
                  } catch (err) {
                    notifyToast(getFriendlyErrorMessage(err, 'Erreur d’envoi'), 'error');
                  } finally {
                    setSecurityBusy(false);
                  }
                }}
                className="px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold"
              >
                Renvoyer le lien
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Profile Hub (default view matching Sketch 4) */}
      {subTab === 'hub' && (
        <div className="max-w-2xl mx-auto space-y-6">
          {/* Header: Avatar (Profil) · Name + Email · Gear (Paramètres) + Logout beneath */}
          <div className="flex flex-col items-center gap-3 pt-1">
            <div className="w-full flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => setSubTab('account')}
                aria-label="Ouvrir mon profil"
                title="Mon profil"
                className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0 hover:border-emerald-500 transition-colors active:scale-95"
              >
                {accountPhotoUrl ? (
                  <img
                    src={accountPhotoUrl}
                    alt={userProfile?.displayName || 'Profil'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-7 h-7 text-slate-700 dark:text-slate-200" />
                )}
              </button>

              <div className="flex-1 min-w-0 text-center pt-1">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                  {userProfile?.displayName || firebaseUser.displayName || 'Utilisateur'}
                </h1>
                {firebaseUser.email && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {firebaseUser.email}
                  </p>
                )}
                {effectiveCategory && (
                  <span
                    className={`inline-block mt-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase ${
                      effectiveCategory === 'services'
                        ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                        : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {effectiveCategory === 'services' ? 'SERVICES' : 'COMMERCE'}
                  </span>
                )}
              </div>

              <div className="flex flex-col items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSubTab('settings')}
                  aria-label="Ouvrir les paramètres"
                  title="Paramètres"
                  className="w-10 h-10 rounded-full flex items-center justify-center text-slate-800 dark:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors active:scale-95"
                >
                  <Settings className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Déconnexion"
                  title="Déconnexion"
                  className="w-10 h-10 rounded-full flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors active:scale-95"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </div>
            </div>

            {myShop && (effectiveCategory !== 'services' || isAdmin) && (
              <button
                type="button"
                onClick={() => setSelectedShopView(myShop)}
                className="px-5 py-1.5 rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors active:scale-95"
              >
                Ma boutique publique
              </button>
            )}
          </div>

          {/* 4 Colored Circular Quick Navigation Buttons (Sketch 4) */}
          <section
            aria-label="Navigation du profil"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl px-4 py-6 sm:px-8 sm:py-8 shadow-xs"
          >
            <div className="grid grid-cols-4 gap-2 sm:gap-4">
              {/* 1: Commandes (Amber) */}
              <button
                type="button"
                onClick={() => setSubTab('orders')}
                aria-label="Commandes"
                title="Commandes"
                className="group flex flex-col items-center gap-2 focus:outline-none"
              >
                <span className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-amber-300 dark:border-amber-700 bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center transition-transform group-active:scale-95">
                  <ShoppingBag className="w-6 h-6 sm:w-7 sm:h-7 text-amber-700 dark:text-amber-300" />
                  {myPurchases.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                      {myPurchases.length > 99 ? '99+' : myPurchases.length}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate max-w-full">
                  Commandes
                </span>
              </button>

              {/* 2: Boutique / Tableau de bord (Violet) */}
              <button
                type="button"
                onClick={() => {
                  if (effectiveCategory === 'services' && !isAdmin) {
                    setSubTab('account');
                    notifyToast('Votre compte est en catégorie SERVICES. Gérez votre annonce dans l’espace SVC.', 'info');
                    return;
                  }
                  setSubTab('merchant');
                }}
                aria-label={effectiveCategory === 'services' && !isAdmin ? 'Mon profil Services' : 'Tableau de bord'}
                title={effectiveCategory === 'services' && !isAdmin ? 'Mon profil Services' : 'Tableau de bord'}
                className="group flex flex-col items-center gap-2 focus:outline-none"
              >
                <span className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-violet-300 dark:border-violet-700 bg-violet-100 dark:bg-violet-950/60 flex items-center justify-center transition-transform group-active:scale-95">
                  {effectiveCategory === 'services' && !isAdmin ? (
                    <Wrench className="w-6 h-6 sm:w-7 sm:h-7 text-violet-700 dark:text-violet-300" />
                  ) : (
                    <Store className="w-6 h-6 sm:w-7 sm:h-7 text-violet-700 dark:text-violet-300" />
                  )}
                </span>
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate max-w-full">
                  {effectiveCategory === 'services' && !isAdmin ? 'Services' : 'Boutique'}
                </span>
              </button>

              {/* 3: Livraisons (Orange / Brown) */}
              <button
                type="button"
                onClick={() => setSubTab('courier')}
                aria-label="Livraisons"
                title="Livraisons"
                className="group flex flex-col items-center gap-2 focus:outline-none"
              >
                <span className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-orange-300 dark:border-orange-700 bg-orange-100 dark:bg-orange-950/60 flex items-center justify-center transition-transform group-active:scale-95">
                  <Truck className="w-6 h-6 sm:w-7 sm:h-7 text-orange-800 dark:text-orange-300" />
                  {receivedOrdersCount + myDeliveries.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                      {receivedOrdersCount + myDeliveries.length > 99
                        ? '99+'
                        : receivedOrdersCount + myDeliveries.length}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate max-w-full">
                  Livraisons
                </span>
              </button>

              {/* 4: Gratuit / Abonnement (Emerald) */}
              <button
                type="button"
                onClick={() => setSubTab('subscription')}
                aria-label={freeLaunchMode ? 'Gratuit (Lancement)' : 'Abonnement'}
                title={freeLaunchMode ? 'Gratuit (Lancement)' : 'Abonnement'}
                className="group flex flex-col items-center gap-2 focus:outline-none"
              >
                <span className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-emerald-300 dark:border-emerald-700 bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center transition-transform group-active:scale-95">
                  <CreditCard className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-700 dark:text-emerald-300" />
                  {subNeedsAttention && (
                    <span className="absolute top-0 right-0 w-3 h-3 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </span>
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate max-w-full">
                  {freeLaunchMode ? 'Gratuit' : 'Abonnement'}
                </span>
              </button>
            </div>
          </section>

          {/* 5: Clean Swipe-Right-to-Delete Notifications List on the Hub */}
          <section aria-label="Notifications" className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Bell className="w-3.5 h-3.5" />
                Notifications
                {hasUnreadNotifs && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500" aria-label="Nouvelles notifications" />
                )}
              </h2>
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubTab('notifications')}
                  className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  Tout voir ({notifications.length})
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800">
                Aucune notification pour le moment.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
                {notifications.map((n) => (
                  <SwipeableNotificationRow
                    key={n.id}
                    disabled={deletingNotifId === n.id}
                    onDelete={() => void handleDeleteNotification(n.id)}
                  >
                    <div className="flex items-center justify-between gap-3 py-3.5 px-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <button
                        type="button"
                        onClick={() => void markNotifRead(n)}
                        className="flex-1 min-w-0 text-left space-y-0.5"
                      >
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug flex items-start gap-2">
                          {!n.read && (
                            <span className="mt-1.5 w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          )}
                          <span className="line-clamp-2">
                            {typeof n.body === 'string' && n.body.trim() ? n.body.trim() : n.title}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatRelativeDate(n.createdAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        disabled={deletingNotifId === n.id}
                        onClick={() => void handleDeleteNotification(n.id)}
                        aria-label="Supprimer la notification"
                        className="w-8 h-8 rounded-full inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </SwipeableNotificationRow>
                ))}
              </div>
            )}
            {notifications.length > 0 && (
              <p className="text-[11px] text-slate-400 text-center">
                Glissez une notification vers la droite pour la supprimer.
              </p>
            )}
          </section>
        </div>
      )}

      {/* Tab Contents */}
      {subTab === 'orders' && canBuy && (
        <div className="space-y-4">
          {myPurchases.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              Vous n’avez pas encore passé de commande.
            </div>
          ) : (
            myPurchases.map((order) => {
              const statusMeta = ORDER_STATUS_LABELS[order.orderStatus] || { label: order.orderStatus, tone: '' };
              const showOrderQr = Boolean(openOrderQrIds[order.id]);
              const canUpdateOrderGps =
                firebaseUser.emailVerified &&
                (order.orderStatus === 'pending' ||
                  order.orderStatus === 'confirmed' ||
                  order.orderStatus === 'preparing' ||
                  order.orderStatus === 'in_delivery');
              return (
                <div
                  key={order.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono-num font-bold">#{order.id.slice(-8)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold truncate">{order.shopName}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${statusMeta.tone}`}>{statusMeta.label}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
                        <span>{PAYMENT_METHOD_LABELS[order.paymentMethod]?.label || order.paymentMethod}</span>
                        <span aria-hidden="true">·</span>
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
                        <span>{formatRelativeDate(order.createdAt)}</span>
                      </p>
                    </div>
                    <p className="text-base font-mono-num font-bold text-emerald-600 shrink-0">
                      {formatXOF(order.totalAmount)}
                    </p>
                  </div>

                  {/* Delivery Progress Track */}
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] text-center">
                    {['pending', 'confirmed', 'in_delivery', 'delivered'].map((step, i) => {
                      const orderIdx =
                        order.orderStatus === 'pending'
                          ? 0
                          : order.orderStatus === 'confirmed' || order.orderStatus === 'preparing'
                            ? 1
                            : order.orderStatus === 'in_delivery'
                              ? 2
                              : order.orderStatus === 'delivered'
                                ? 3
                                : -1;
                      const reached = orderIdx >= i;
                      return (
                        <div key={step} className="space-y-1">
                          <div className={`h-1.5 rounded-full ${reached ? 'bg-emerald-600' : 'bg-slate-200 dark:bg-slate-800'}`} />
                          <span className={reached ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-400'}>
                            {step === 'pending' ? 'Commandée' : step === 'confirmed' ? 'Préparation' : step === 'in_delivery' ? 'En route' : 'Livrée'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      {order.deliveryAddress}, {order.deliveryCity}
                      {typeof order.deliveryLat === 'number' && typeof order.deliveryLng === 'number'
                        ? ` · GPS (${order.deliveryLat.toFixed(4)}, ${order.deliveryLng.toFixed(4)})`
                        : ''}
                    </span>
                  </p>

                  {order.courierName && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-emerald-600" />
                      Livreur assigné : <span className="font-semibold">{order.courierName}</span>
                    </p>
                  )}

                  {order.paymentMethod === 'wave' &&
                    order.orderStatus !== 'cancelled' &&
                    order.orderStatus !== 'refunded' &&
                    (order.paymentStatus === 'pending' || order.paymentStatus === 'failed') && (() => {
                      const targetShop = shops.find((s) => s.id === order.shopId);
                      const wavePhone = getShopWavePhone(targetShop);
                      const waveUrl = isSafeWaveUrl(targetShop?.waveBusinessUrl)
                        ? targetShop!.waveBusinessUrl!.trim()
                        : null;
                      return (
                        <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/75 dark:bg-sky-950/35 p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-bold text-sky-900 dark:text-sky-200">
                              <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
                              <span>Payer directement par Wave</span>
                            </div>
                            <span className="text-xs font-mono-num font-extrabold text-emerald-700 dark:text-emerald-400">
                              {formatXOF(order.totalAmount)}
                            </span>
                          </div>
                          {wavePhone ? (
                            <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-lg px-3 py-2 border border-sky-200/80 dark:border-sky-900">
                              <span className="text-sm font-mono-num font-bold text-slate-900 dark:text-slate-100 truncate">
                                {formatWavePhoneDisplay(wavePhone)}
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await copyTextToClipboard(getWavePhoneDigits(wavePhone) || wavePhone);
                                  if (ok) {
                                    setCopiedWaveOrderId(order.id);
                                    notifyToast('Numéro Wave copié', 'success');
                                    setTimeout(() => {
                                      setCopiedWaveOrderId((prev) => (prev === order.id ? null : prev));
                                    }, 2000);
                                  } else {
                                    notifyToast('Impossible de copier le numéro.', 'error');
                                  }
                                }}
                                className="min-h-[32px] px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                              >
                                {copiedWaveOrderId === order.id ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                {copiedWaveOrderId === order.id ? 'Copié' : 'Copier'}
                              </button>
                            </div>
                          ) : (
                            <p className="text-[11px] text-amber-800 dark:text-amber-300">
                              Numéro Wave non renseigné par cette boutique. Contactez le vendeur dans Messages.
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {waveUrl && (
                              <a
                                href={waveUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[36px] px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Ouvrir Wave
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={
                                Boolean(waveNotifiedOrderIds[order.id]) ||
                                notifyingWaveOrderId === order.id
                              }
                              onClick={() => void handleNotifyOrderWaveSent(order)}
                              className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-65"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {waveNotifiedOrderIds[order.id]
                                ? 'Vendeur prévenu'
                                : notifyingWaveOrderId === order.id
                                  ? 'Envoi...'
                                  : 'J’ai envoyé par Wave'}
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500">
                      {order.items.map((it) => `${it.quantity}× ${it.title}`).join(', ')}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenOrderQrIds((prev) => ({ ...prev, [order.id]: !prev[order.id] }))
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        {showOrderQr ? 'Masquer QR' : 'QR commande'}
                      </button>

                      {order.orderStatus !== 'cancelled' &&
                        order.orderStatus !== 'refunded' &&
                        (order.paymentStatus === 'pending' || order.paymentStatus === 'failed') &&
                        (order.orderStatus === 'delivered' ? (
                          <button
                            type="button"
                            disabled={confirmingPaymentOrderId === order.id}
                            onClick={() =>
                              setOpenPostDeliveryPayId((prev) => (prev === order.id ? null : order.id))
                            }
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>
                              {confirmingPaymentOrderId === order.id
                                ? 'Confirmation...'
                                : 'Payer après la livraison'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              notifyToast(
                                'Le bouton sera actif pour régler et confirmer dès que la commande sera marquée comme livrée.',
                                'info',
                              )
                            }
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Payer après la livraison</span>
                          </button>
                        ))}

                      {order.orderStatus === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(order)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                        >
                          Annuler
                        </button>
                      )}
                      {order.orderStatus === 'delivered' && (
                        <button
                          type="button"
                          onClick={() => setDisputeOrder(order)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                          Réclamation
                        </button>
                      )}
                      {(order.orderStatus === 'delivered' || order.orderStatus === 'refunded') && (
                        confirmDeleteOrderId === order.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingOrderId === order.id}
                              onClick={() => void handleDeleteDeliveredOrder(order)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
                            >
                              {deletingOrderId === order.id ? 'Suppression...' : 'Confirmer'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingOrderId === order.id}
                              onClick={() => setConfirmDeleteOrderId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-60"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderId(order.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Supprimer
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {openPostDeliveryPayId === order.id &&
                    order.orderStatus === 'delivered' &&
                    (order.paymentStatus === 'pending' || order.paymentStatus === 'failed') && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 font-mono-num">
                              Paiement après livraison · #{order.id.slice(-8)}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                              Réglez le commerçant puis confirmez votre paiement.
                            </p>
                          </div>
                          <span className="text-sm font-mono-num font-extrabold text-emerald-700 dark:text-emerald-300">
                            {formatXOF(order.totalAmount)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={confirmingPaymentOrderId === order.id}
                            onClick={() => void handleConfirmPayment(order)}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {confirmingPaymentOrderId === order.id
                              ? 'Confirmation...'
                              : 'Confirmer le paiement'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenPostDeliveryPayId(null)}
                            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                          >
                            Fermer
                          </button>
                        </div>
                      </div>
                    )}

                  {showOrderQr && (
                    <ClientLocationQrCard
                      compact
                      orderId={order.id}
                      title={`QR Commande #${order.id.slice(-8)}`}
                      lat={order.deliveryLat ?? clientGeo?.lat}
                      lng={order.deliveryLng ?? clientGeo?.lng}
                      address={order.deliveryAddress}
                      city={order.deliveryCity}
                      locating={updatingOrderGeoId === order.id}
                      onCaptureGps={
                        canUpdateOrderGps
                          ? async () => {
                              setUpdatingOrderGeoId(order.id);
                              try {
                                const coords = await requestBrowserLocation();
                                setClientGeo(coords);
                                try {
                                  localStorage.setItem(
                                    `shopconnect_client_geo_${firebaseUser.uid}`,
                                    JSON.stringify(coords),
                                  );
                                } catch {
                                  // ignore
                                }
                                await updateDoc(doc(db, 'orders', order.id), {
                                  deliveryLat: coords.lat,
                                  deliveryLng: coords.lng,
                                  updatedAt: serverTimestamp(),
                                });
                                notifyToast('Position GPS de la commande mise à jour !', 'success');
                              } catch (err) {
                                notifyToast(
                                  getFriendlyErrorMessage(err, 'Impossible de mettre à jour la position GPS.'),
                                  'error',
                                );
                                if ((err as { code?: string })?.code === 'permission-denied') {
                                  logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
                                }
                              } finally {
                                setUpdatingOrderGeoId(null);
                              }
                            }
                          : undefined
                      }
                    />
                  )}
                </div>
              );
            })
          )}

          {hasMoreOrders && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMoreOrders}
                onClick={() => {
                  void loadMoreOrders();
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreOrders ? 'Chargement...' : 'Charger plus de commandes'}
              </button>
            </div>
          )}

          {disputeOrder && (
            <form
              onSubmit={handleSubmitDispute}
              className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-2xl p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-rose-600">
                Ouvrir une réclamation pour #{disputeOrder.id.slice(-8)}
              </h3>
              <textarea
                rows={3}
                required
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Décrivez le motif du retour ou de la réclamation..."
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <div className="flex gap-2">
                <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">
                  Envoyer la réclamation
                </button>
                <button
                  type="button"
                  onClick={() => setDisputeOrder(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Annuler
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {subTab === 'courier' && (
        <div className="space-y-6">
          {canPublish && myShop && <MerchantDashboard section="orders" />}

          {(userProfile?.role === 'courier' || myDeliveries.length > 0 || !myShop) && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Espace Livreur · Mes courses assignées
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Partagez votre identifiant aux commerçants pour recevoir des livraisons :{' '}
                <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                  {firebaseUser.uid}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard?.writeText(firebaseUser.uid);
                  notifyToast('Identifiant livreur copié !', 'success');
                } catch {
                  notifyToast(firebaseUser.uid, 'info');
                }
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Copier mon ID livreur
            </button>
          </div>

          {myDeliveries.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              Aucune livraison ne vous est assignée pour le moment.
            </div>
          ) : (
            myDeliveries.map((order) => {
              const statusMeta = ORDER_STATUS_LABELS[order.orderStatus] || { label: order.orderStatus, tone: '' };
              const showOrderQr = Boolean(openOrderQrIds[`courier_${order.id}`]);
              const isBusy = courierBusyOrderId === order.id;
              return (
                <div
                  key={order.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono-num font-bold">#{order.id.slice(-8)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold truncate">{order.shopName}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${statusMeta.tone}`}>{statusMeta.label}</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 font-medium">
                        Client : {order.buyerName} · {order.buyerPhone}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>{PAYMENT_METHOD_LABELS[order.paymentMethod]?.label || order.paymentMethod}</span>
                        <span aria-hidden="true">·</span>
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
                        <span>{formatRelativeDate(order.createdAt)}</span>
                      </p>
                    </div>
                    <p className="text-base font-mono-num font-bold text-emerald-600 shrink-0">
                      {formatXOF(order.totalAmount)}
                    </p>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      {order.deliveryAddress}, {order.deliveryCity}
                      {typeof order.deliveryLat === 'number' && typeof order.deliveryLng === 'number'
                        ? ` · GPS (${order.deliveryLat.toFixed(4)}, ${order.deliveryLng.toFixed(4)})`
                        : ''}
                    </span>
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500">
                      {order.items.map((it) => `${it.quantity}× ${it.title}`).join(', ')}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenOrderQrIds((prev) => ({ ...prev, [`courier_${order.id}`]: !prev[`courier_${order.id}`] }))
                        }
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        {showOrderQr ? 'Masquer QR' : 'QR client'}
                      </button>

                      {(order.orderStatus === 'confirmed' || order.orderStatus === 'preparing') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            if (!firebaseUser.emailVerified) return;
                            setCourierBusyOrderId(order.id);
                            try {
                              await updateDoc(doc(db, 'orders', order.id), {
                                orderStatus: 'in_delivery',
                                updatedAt: serverTimestamp(),
                              });
                              notifyToast('Livraison démarrée (En cours)', 'success');
                            } catch (err) {
                              notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour la livraison.'), 'error');
                              logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
                            } finally {
                              setCourierBusyOrderId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Démarrer la livraison
                        </button>
                      )}

                      {order.orderStatus === 'in_delivery' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            if (!firebaseUser.emailVerified) return;
                            setCourierBusyOrderId(order.id);
                            try {
                              await updateDoc(doc(db, 'orders', order.id), {
                                orderStatus: 'delivered',
                                updatedAt: serverTimestamp(),
                              });
                              notifyToast('Livraison confirmée comme livrée ! Le client peut confirmer son paiement.', 'success');
                            } catch (err) {
                              notifyToast(getFriendlyErrorMessage(err, 'Impossible de finaliser la livraison.'), 'error');
                              logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
                            } finally {
                              setCourierBusyOrderId(null);
                            }
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Confirmer livrée
                        </button>
                      )}
                    </div>
                  </div>

                  {showOrderQr && (
                    <ClientLocationQrCard
                      compact
                      orderId={order.id}
                      title={`QR Commande #${order.id.slice(-8)}`}
                      lat={order.deliveryLat}
                      lng={order.deliveryLng}
                      address={order.deliveryAddress}
                      city={order.deliveryCity}
                    />
                  )}
                </div>
              );
            })
          )}
            </div>
          )}
        </div>
      )}

      {subTab === 'merchant' && canPublish && <MerchantDashboard section="overview" />}
      {subTab === 'subscription' && (
        userProfile?.role === 'merchant' || freeLaunchMode ? (
          <SubscriptionView />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2 max-w-xl mx-auto">
            <CreditCard className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Abonnement commerçant
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aucun abonnement requis pour votre compte actuellement.
            </p>
          </div>
        )
      )}
      {subTab === 'admin' && isAdmin && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour aux paramètres
          </button>
          <AdminDashboard />
        </div>
      )}

      {subTab === 'upgrade' && userProfile?.role === 'client' && (
        <div className="max-w-2xl space-y-5">
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour aux paramètres
          </button>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Store className="w-5 h-5 text-emerald-600" />
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Demande de passage au compte Commerçant
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Le rôle d’un compte est strictement verrouillé. Pour ouvrir une boutique et publier des produits, envoyez une demande à l’administration. Une fois acceptée, votre compte deviendra un compte Commerçant.
            </p>
            {roleRequests.some((r) => r.status === 'pending') ? (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                Une demande est déjà en attente de validation par l’administrateur.
              </div>
            ) : (
              <form onSubmit={handleSubmitRoleRequest} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nom de votre future boutique
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={requestShopName}
                    onChange={(e) => setRequestShopName(e.target.value)}
                    placeholder="Ex : Atelier Ndar Style"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Présentez votre activité (motivation)
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={5}
                    maxLength={500}
                    value={requestMotivation}
                    onChange={(e) => setRequestMotivation(e.target.value)}
                    placeholder="Type de produits que vous souhaitez vendre, ville, expérience..."
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingRoleReq}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {submittingRoleReq ? 'Envoi en cours...' : 'Envoyer ma demande'}
                </button>
              </form>
            )}
          </div>

          {roleRequests.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
              {roleRequests.map((req) => (
                <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {req.shopName}
                      </span>
                      <span
                        className={`text-[11px] font-semibold uppercase ${
                          req.status === 'approved'
                            ? 'text-emerald-600'
                            : req.status === 'rejected'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                        }`}
                      >
                        {req.status === 'approved'
                          ? 'Acceptée'
                          : req.status === 'rejected'
                            ? 'Refusée'
                            : 'En attente'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 break-words">{req.motivation}</p>
                    {req.adminNote && (
                      <p className="text-[11px] text-slate-500 italic">Note admin : {req.adminNote}</p>
                    )}
                  </div>
                  {req.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void handleCancelRoleRequest(req.id)}
                      className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold shrink-0"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'notifications' && (
        <div className="space-y-3">
          {notifications.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <Bell className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Aucune notification pour le moment.
              </p>
              <p className="text-xs text-slate-400">
                Vos alertes de commandes, messages et boutiques suivies apparaîtront ici sous forme de cartes.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {notifications.map((n) => {
                const matchedShop = n.targetShopId ? shops.find((s) => s.id === n.targetShopId) : undefined;
                const avatarSrc = resolveMediaUrl(n.senderPhotoUrl || matchedShop?.logoUrl || '', '');
                const senderLabel = n.senderName || matchedShop?.name || '';
                const dateTimeLabel = formatNotifDateTime(n.createdAt);
                const NotifIcon =
                  n.type === 'order'
                    ? ShoppingBag
                    : n.type === 'message'
                      ? MessageSquare
                      : n.type === 'payment'
                        ? CreditCard
                        : Bell;

                return (
                  <SwipeableNotificationRow
                    key={n.id}
                    disabled={deletingNotifId === n.id}
                    onDelete={() => void handleDeleteNotification(n.id)}
                    className="rounded-2xl"
                  >
                    <article
                      className={`group relative rounded-2xl border p-4 shadow-xs transition-all hover:shadow-sm ${
                        n.read
                          ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-85 hover:opacity-100'
                          : 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => void markNotifRead(n)}
                          className="flex-1 min-w-0 flex items-start gap-3 text-left"
                        >
                          <div className="relative shrink-0">
                            {avatarSrc ? (
                              <img
                                src={avatarSrc}
                                alt={senderLabel || n.title}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                              />
                            ) : (
                              <div
                                className={`w-11 h-11 rounded-full flex items-center justify-center ${
                                  n.read
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                    : 'bg-emerald-600 text-white'
                                }`}
                              >
                                <NotifIcon className="w-5 h-5" />
                              </div>
                            )}
                            {!n.read && (
                              <span
                                aria-label="Notification non lue"
                                className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                              />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                {senderLabel && (
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 truncate">
                                    {senderLabel}
                                  </p>
                                )}
                                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
                                  {n.title}
                                </p>
                              </div>
                              {!n.read && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                                  Nouveau
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                              {n.body}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 text-[11px] text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {dateTimeLabel || formatRelativeDate(n.createdAt)}
                              </span>
                              {dateTimeLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{formatRelativeDate(n.createdAt)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={deletingNotifId === n.id}
                          onClick={() => void handleDeleteNotification(n.id)}
                          aria-label="Supprimer la notification"
                          title="Supprimer cette notification"
                          className="glass-icon-btn h-9 w-9 text-slate-500 hover:text-rose-600 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </article>
                  </SwipeableNotificationRow>
                );
              })}
            </div>
          )}
          {notifications.length > 0 && (
            <p className="text-[11px] text-slate-400 text-center pt-1">
              Glissez une notification vers la droite pour la supprimer.
            </p>
          )}
        </div>
      )}

      {subTab === 'account' && (
        <div className="space-y-6 max-w-2xl mx-auto">
          {/* Mutually Exclusive Account Category Selector (COMMERCE vs SERVICES) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Catégorie du compte
              </h3>
              {effectiveCategory && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <Lock className="w-3.5 h-3.5" />
                  Verrouillée
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Choisissez une seule catégorie pour votre compte. Un compte ne peut jamais utiliser COMMERCE et SERVICES en même temps.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={categoryBusy || (Boolean(effectiveCategory) && effectiveCategory !== 'commerce')}
                onClick={() => void handleSelectAccountCategory('commerce')}
                className={`p-4 rounded-2xl border-2 text-left transition-all flex flex-col gap-1.5 ${
                  effectiveCategory === 'commerce'
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                    : effectiveCategory === 'services'
                      ? 'border-slate-200 dark:border-slate-800 opacity-45 cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Store className="w-5 h-5 text-emerald-600" />
                  {effectiveCategory === 'commerce' && <Check className="w-4 h-4 text-emerald-600" />}
                </div>
                <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">COMMERCE</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Boutique, produits & vidéos</span>
              </button>

              <button
                type="button"
                disabled={categoryBusy || (Boolean(effectiveCategory) && effectiveCategory !== 'services')}
                onClick={() => void handleSelectAccountCategory('services')}
                className={`p-4 rounded-2xl border-2 text-left transition-all flex flex-col gap-1.5 ${
                  effectiveCategory === 'services'
                    ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/40'
                    : effectiveCategory === 'commerce'
                      ? 'border-slate-200 dark:border-slate-800 opacity-45 cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-700 hover:border-sky-500'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Wrench className="w-5 h-5 text-sky-600" />
                  {effectiveCategory === 'services' && <Check className="w-4 h-4 text-sky-600" />}
                </div>
                <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">SERVICES</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Annonce prestataire (1 active)</span>
              </button>
            </div>
          </section>

          <form
            onSubmit={handleSaveProfile}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5"
          >
            <h3 className="text-base font-bold">Profil Google & informations personnelles</h3>

            {/* Photo + Changer (Sketch 6) */}
            <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {accountPhotoUrl ? (
                <img
                  src={accountPhotoUrl}
                  alt={userProfile?.displayName || 'Profil'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-16 h-16 rounded-full object-cover border-2 border-white dark:border-slate-800 shadow-xs"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold text-lg">
                  {(userProfile?.displayName || 'U').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Photo de profil
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="cursor-pointer min-h-[38px] px-4 py-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-emerald-500 inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5" />
                    {uploadingAvatar ? 'Envoi...' : 'Changer'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingAvatar}
                      className="hidden"
                      onChange={handleProfilePhotoUpload}
                    />
                  </label>
                  {myShop && effectiveCategory !== 'services' && accountPhotoUrl && myShop.logoUrl !== accountPhotoUrl && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!firebaseUser.emailVerified) {
                          notifyToast('Veuillez vérifier votre e-mail avant de modifier votre boutique.', 'info');
                          return;
                        }
                        try {
                          await updateDoc(doc(db, 'shops', myShop.id), {
                            logoUrl: clampStr(accountPhotoUrl, 300),
                            updatedAt: serverTimestamp(),
                          });
                          notifyToast('Photo du compte appliquée à votre boutique', 'success');
                        } catch (err) {
                          notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour le logo.'), 'error');
                          logFirestoreError(err, OperationType.UPDATE, `shops/${myShop.id}`);
                        }
                      }}
                      className="min-h-[38px] px-4 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      Appliquer à ma boutique
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* First Name / Last Name / Email (Protected Google Info) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Prénom</label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Prénom"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Nom</label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Nom de famille"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Nom affiché</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Téléphone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+221 77 ..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Adresse e-mail (compte Google protégé)</label>
              <div className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate flex-1">{firebaseUser.email || 'Non renseignée'}</span>
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </div>
            </div>

            {/* Automatic GPS Localization with Actualiser button (Sketch 6) */}
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <MapPin className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Localisation GPS automatique
                  </p>
                  <p className="text-xs font-mono-num text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    {clientGeo
                      ? `${clientGeo.lat.toFixed(5)}, ${clientGeo.lng.toFixed(5)}`
                      : 'Position GPS non enregistrée'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={locatingClient}
                onClick={() => void handleRefreshProfileGps()}
                className="min-h-[40px] px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${locatingClient ? 'animate-spin' : ''}`} />
                {locatingClient ? 'Localisation...' : 'Actualiser'}
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Localisation locale (Région → Département → Commune → Quartier)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Région</label>
                  <select
                    value={region}
                    onChange={(e) => {
                      const nextRegion = e.target.value;
                      setRegion(nextRegion);
                      setDepartment('');
                      setCommune('');
                      setQuartier('');
                      setCity(nextRegion);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {REGION_NAMES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Département</label>
                  <select
                    value={department}
                    onChange={(e) => {
                      setDepartment(e.target.value);
                      setCommune('');
                      setQuartier('');
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Sélectionner...</option>
                    {availableDepartments.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Commune</label>
                  <select
                    value={commune}
                    onChange={(e) => {
                      const nextCom = e.target.value;
                      setCommune(nextCom);
                      setQuartier('');
                      if (nextCom) setCity(nextCom);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Sélectionner...</option>
                    {availableCommunes.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Quartier</label>
                  {availableQuartiers.length > 0 ? (
                    <select
                      value={quartier}
                      onChange={(e) => setQuartier(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="">Sélectionner...</option>
                      {availableQuartiers.map((q) => (
                        <option key={q} value={q}>{q}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={quartier}
                      onChange={(e) => setQuartier(e.target.value)}
                      placeholder="Ex : Liberté 6, Grand Yoff..."
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Ville principale</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Adresse par défaut</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Ex : Sacré-Cœur 3, Villa 45"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <button
              type="submit"
              className="min-h-[44px] px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <Check className="w-4 h-4" />
              Enregistrer mes informations
            </button>
          </form>

          {(effectiveCategory === 'services' || isAdmin) && <ServiceAccountCard />}
        </div>
      )}

      {subTab === 'settings' && (
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Colonne 1 : Préférences + Appareil */}
          <div className="space-y-5">
            {/* Préférences */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 pt-4 pb-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Préférences</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {/* Thème */}
                <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {theme === 'dark' ? (
                      <Moon className="w-4 h-4 text-indigo-400 shrink-0" />
                    ) : (
                      <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">Thème</span>
                  </div>
                  <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setThemeMode('light');
                        if (firebaseUser.emailVerified) {
                          void updateUserProfile({ themePreference: 'light' });
                        }
                      }}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        theme === 'light'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      Clair
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setThemeMode('dark');
                        if (firebaseUser.emailVerified) {
                          void updateUserProfile({ themePreference: 'dark' });
                        }
                      }}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        theme === 'dark'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      Sombre
                    </button>
                  </div>
                </div>

                {/* Notifications */}
                <div className="px-5 py-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Bell className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">Notifications</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {notificationPermission === 'granted'
                            ? 'Activées'
                            : notificationPermission === 'denied'
                              ? 'Bloquées dans le navigateur'
                              : notificationPermission === 'unsupported'
                                ? 'Indisponibles'
                                : 'Désactivées'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={permBusy !== null || notificationPermission === 'unsupported'}
                      onClick={async () => {
                        setPermBusy('notifications');
                        try {
                          await requestNotificationPermission();
                        } finally {
                          setPermBusy(null);
                        }
                      }}
                      className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
                        notificationPermission === 'granted'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      {permBusy === 'notifications'
                        ? '...'
                        : notificationPermission === 'granted'
                          ? 'Vérifier'
                          : 'Activer'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 pl-7">
                    {(
                      [
                        { key: 'messages' as const, label: 'Messages', enabled: notificationPrefs.messages },
                        { key: 'orders' as const, label: 'Commandes', enabled: notificationPrefs.orders },
                        { key: 'followedProducts' as const, label: 'Boutiques suivies', enabled: notificationPrefs.followedProducts },
                      ]
                    ).map((pref) => (
                      <button
                        key={pref.key}
                        type="button"
                        aria-pressed={pref.enabled}
                        onClick={() => updateNotificationPrefs({ [pref.key]: !pref.enabled })}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          pref.enabled
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
                        }`}
                      >
                        {pref.enabled && <Check className="w-3.5 h-3.5 shrink-0" />}
                        {pref.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Paiement par défaut */}
                <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CreditCard className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">Paiement</span>
                  </div>
                  <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0">
                    {(
                      [
                        { id: 'wave' as PaymentMethod, label: 'Wave' },
                        { id: 'cod' as PaymentMethod, label: 'Livraison' },
                      ] as const
                    ).map((opt) => {
                      const active = userPreferences.defaultPaymentMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            updateUserPreferences({ defaultPaymentMethod: opt.id });
                            notifyToast(`Paiement : ${PAYMENT_METHOD_LABELS[opt.id].label}`, 'success');
                          }}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                            active
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Autorisations appareil */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Autorisations</h3>
                <button
                  type="button"
                  disabled={permBusy !== null}
                  onClick={async () => {
                    setPermBusy('all');
                    try {
                      await probeMediaPermission('both');
                      setPermStates((prev) => ({ ...prev, camera: 'granted', microphone: 'granted' }));
                      notifyToast('Caméra et micro autorisés !', 'success');
                    } catch (err) {
                      notifyToast(err instanceof Error ? err.message : 'Autorisation refusée', 'error');
                      const [cam, mic] = await Promise.all([
                        querySinglePermission('camera'),
                        querySinglePermission('microphone'),
                      ]);
                      setPermStates((prev) => ({
                        ...prev,
                        camera: cam === 'unknown' ? 'denied' : cam,
                        microphone: mic === 'unknown' ? 'denied' : mic,
                      }));
                    } finally {
                      setPermBusy(null);
                    }
                  }}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap disabled:opacity-50"
                >
                  {permBusy === 'all' ? 'Demande...' : 'Tout activer'}
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(
                  [
                    {
                      id: 'camera' as const,
                      label: 'Caméra',
                      desc: 'Photos, vidéos & appels',
                      icon: Camera,
                      state: permStates.camera,
                      onRequest: async () => {
                        setPermBusy('camera');
                        try {
                          await probeMediaPermission('camera');
                          setPermStates((prev) => ({ ...prev, camera: 'granted' }));
                          notifyToast('Caméra autorisée !', 'success');
                        } catch (err) {
                          setPermStates((prev) => ({ ...prev, camera: 'denied' }));
                          notifyToast(err instanceof Error ? err.message : 'Caméra refusée', 'error');
                        } finally {
                          setPermBusy(null);
                        }
                      },
                    },
                    {
                      id: 'microphone' as const,
                      label: 'Microphone',
                      desc: 'Notes vocales & appels',
                      icon: Mic,
                      state: permStates.microphone,
                      onRequest: async () => {
                        setPermBusy('microphone');
                        try {
                          await probeMediaPermission('microphone');
                          setPermStates((prev) => ({ ...prev, microphone: 'granted' }));
                          notifyToast('Microphone autorisé !', 'success');
                        } catch (err) {
                          setPermStates((prev) => ({ ...prev, microphone: 'denied' }));
                          notifyToast(err instanceof Error ? err.message : 'Microphone refusé', 'error');
                        } finally {
                          setPermBusy(null);
                        }
                      },
                    },
                    {
                      id: 'geolocation' as const,
                      label: 'Localisation GPS',
                      desc: 'Livraison & adresse',
                      icon: MapPin,
                      state: permStates.geolocation,
                      onRequest: async () => {
                        setPermBusy('geolocation');
                        try {
                          const coords = await requestBrowserLocation();
                          setClientGeo(coords);
                          try {
                            localStorage.setItem(`shopconnect_client_geo_${firebaseUser.uid}`, JSON.stringify(coords));
                          } catch {
                            // ignore storage errors
                          }
                          setPermStates((prev) => ({ ...prev, geolocation: 'granted' }));
                          notifyToast('Localisation GPS autorisée !', 'success');
                        } catch (err) {
                          setPermStates((prev) => ({ ...prev, geolocation: 'denied' }));
                          notifyToast(err instanceof Error ? err.message : 'GPS refusé', 'error');
                        } finally {
                          setPermBusy(null);
                        }
                      },
                    },
                  ]
                ).map((item) => {
                  const Icon = item.icon;
                  const statusText =
                    item.state === 'granted'
                      ? 'Autorisée'
                      : item.state === 'denied'
                        ? 'Bloquée'
                        : item.state === 'unsupported'
                          ? 'Indisponible'
                          : 'À activer';
                  return (
                    <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                            {item.label}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {item.desc} · {statusText}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={permBusy !== null || item.state === 'unsupported'}
                        onClick={() => void item.onRequest()}
                        className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
                          item.state === 'granted'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {permBusy === item.id ? '...' : item.state === 'granted' ? 'Vérifier' : 'Activer'}
                      </button>
                    </div>
                  );
                })}
              </div>
              {isAppleDevice() && (
                <p className="px-5 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
                  Sur Safari iPhone/Mac : touchez « AA » puis Réglages du site web pour débloquer une autorisation.
                </p>
              )}
            </section>
          </div>

          {/* Colonne 2 : Raccourcis + Compte & Sécurité */}
          <div className="space-y-5">
            {/* Aide & Boutique */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 pt-4 pb-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Boutique & Aide</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {/* Service client */}
                <a
                  href="tel:+221789681683"
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">Service client</p>
                      <p className="text-xs font-mono-num text-emerald-700 dark:text-emerald-400">78 968 16 83</p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 shrink-0">
                    Appeler
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </a>

                {/* Administration */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setSubTab('admin')}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">Administration</span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}

                {/* Contacts (repliable) */}
                <details className="group">
                  <summary className="list-none cursor-pointer px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <Users className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">Contacts</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {matchedContactHashes.size > 0
                            ? `${matchedContactHashes.size} numéro(s) actif(s)`
                            : 'Trouver mes commerçants'}
                        </p>
                      </div>
                    </div>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="px-5 pb-4 pt-1 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={contactBusy}
                        onClick={async () => {
                          setContactBusy(true);
                          try {
                            saveContactMatchConsent(true);
                            setContactConsent(true);
                            if (supportsContactPickerApi()) {
                              const res = await pickAndHashContacts();
                              refreshMatchedContactHashes();
                              notifyToast(
                                res.addedCount > 0
                                  ? `${res.addedCount} contact(s) ajouté(s).`
                                  : 'Aucun nouveau numéro sélectionné.',
                                res.addedCount > 0 ? 'success' : 'info',
                              );
                            } else {
                              setShowManualPhones(true);
                            }
                          } catch (err) {
                            notifyToast(getFriendlyErrorMessage(err, 'Accès aux contacts annulé.'), 'info');
                          } finally {
                            setContactBusy(false);
                          }
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <Users className="w-3.5 h-3.5" />
                        {supportsContactPickerApi() ? 'Choisir des contacts' : 'Ajouter des numéros'}
                      </button>
                      {(contactConsent || matchedContactHashes.size > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            clearContactMatchData();
                            setContactConsent(false);
                            setShowManualPhones(false);
                            setManualPhonesInput('');
                            refreshMatchedContactHashes();
                            notifyToast('Contacts retirés de cet appareil.', 'info');
                          }}
                          className="min-h-[38px] px-3 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                    {(showManualPhones || !supportsContactPickerApi()) && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={manualPhonesInput}
                          onChange={(e) => setManualPhonesInput(e.target.value)}
                          placeholder="77 123 45 67, 78 ..."
                          className="flex-1 min-w-0 h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          disabled={contactBusy || !manualPhonesInput.trim()}
                          onClick={async () => {
                            setContactBusy(true);
                            try {
                              saveContactMatchConsent(true);
                              setContactConsent(true);
                              const res = await addManualPhonesToHashes(manualPhonesInput);
                              setManualPhonesInput('');
                              refreshMatchedContactHashes();
                              notifyToast(`${res.addedCount} numéro(s) ajouté(s).`, 'success');
                            } catch {
                              notifyToast('Impossible de traiter ces numéros.', 'error');
                            } finally {
                              setContactBusy(false);
                            }
                          }}
                          className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold disabled:opacity-50 shrink-0"
                        >
                          Ajouter
                        </button>
                      </div>
                    )}
                  </div>
                </details>
              </div>
            </section>

            {/* Compte & Sécurité */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 pt-4 pb-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Compte & Sécurité</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {/* E-mail */}
                <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <MailCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                        {firebaseUser.email || 'E-mail'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {firebaseUser.emailVerified ? 'Vérifié' : 'Non vérifié'}
                      </p>
                    </div>
                  </div>
                  {!firebaseUser.emailVerified && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={securityBusy}
                        onClick={async () => {
                          setSecurityBusy(true);
                          try {
                            await reloadUserVerification();
                          } catch (err) {
                            notifyToast(getFriendlyErrorMessage(err, 'Vérification impossible'), 'error');
                          } finally {
                            setSecurityBusy(false);
                          }
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        J’ai vérifié
                      </button>
                      <button
                        type="button"
                        disabled={securityBusy}
                        onClick={async () => {
                          setSecurityBusy(true);
                          try {
                            await resendEmailVerification();
                          } catch (err) {
                            notifyToast(getFriendlyErrorMessage(err, 'Erreur d’envoi'), 'error');
                          } finally {
                            setSecurityBusy(false);
                          }
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                      >
                        Renvoyer
                      </button>
                    </div>
                  )}
                </div>

                {/* Mot de passe */}
                {firebaseUser.email && (
                  <button
                    type="button"
                    disabled={securityBusy}
                    onClick={async () => {
                      if (!firebaseUser.email) return;
                      setSecurityBusy(true);
                      try {
                        await resetPassword(firebaseUser.email);
                      } catch (err) {
                        notifyToast(getFriendlyErrorMessage(err, 'Erreur lors de la demande'), 'error');
                      } finally {
                        setSecurityBusy(false);
                      }
                    }}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                        Mot de passe
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      Réinitialiser
                    </span>
                  </button>
                )}

                {/* Export données */}
                <button
                  type="button"
                  onClick={() => {
                    const exportPayload = {
                      exportedAt: new Date().toISOString(),
                      profile: userProfile,
                      preferences: userPreferences,
                      ordersCount: myPurchases.length,
                      orders: myPurchases,
                    };
                    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `shopconnect-donnees-${firebaseUser.uid.slice(0, 8)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    notifyToast('Export de vos données téléchargé', 'success');
                  }}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Download className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      Mes données
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    Exporter
                  </span>
                </button>

                {/* Vider le panier */}
                {canBuy && cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCart();
                      notifyToast('Panier vidé', 'info');
                    }}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-rose-50/50 dark:hover:bg-rose-950/20 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                      <span className="text-sm font-medium text-rose-600 dark:text-rose-400">
                        Vider le panier ({cartItems.reduce((s, i) => s + i.quantity, 0)})
                      </span>
                    </div>
                  </button>
                )}

                {/* Utilisateurs bloqués */}
                <details className="group">
                  <summary className="list-none cursor-pointer px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <Ban className="w-4 h-4 text-slate-500 shrink-0" />
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                        Utilisateurs bloqués ({userProfile?.blockedUserIds?.length || 0})
                      </span>
                    </div>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="px-5 pb-4 pt-1 space-y-2">
                    {!userProfile?.blockedUserIds || userProfile.blockedUserIds.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">Aucun utilisateur bloqué.</p>
                    ) : (
                      userProfile.blockedUserIds.map((blockedId) => {
                        const conv = conversations.find((c) => c.participantIds.includes(blockedId));
                        const label =
                          conv?.participantNames?.[blockedId] ||
                          conv?.shopName ||
                          `Utilisateur ${blockedId.slice(0, 8)}`;
                        return (
                          <div key={blockedId} className="flex items-center justify-between gap-2 py-1 text-xs">
                            <span className="font-medium truncate">{label}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const next = (userProfile.blockedUserIds || []).filter((id) => id !== blockedId);
                                void updateUserProfile({ blockedUserIds: next });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold shrink-0"
                            >
                              Débloquer
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </details>

                {/* Gérer le compte (repliable : désactiver / supprimer) */}
                <details className="group">
                  <summary className="list-none cursor-pointer px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserX className="w-4 h-4 text-rose-500 shrink-0" />
                      <span className="text-sm font-medium text-rose-600 dark:text-rose-400">
                        Désactiver ou supprimer le compte
                      </span>
                    </div>
                    <ChevronDown className="w-4 h-4 text-rose-400 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="px-5 pb-4 pt-1 space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {isDeactivated ? (
                        <button
                          type="button"
                          disabled={accountActionBusy !== null}
                          onClick={async () => {
                            setAccountActionBusy('reactivate');
                            try {
                              await reactivateAccount();
                            } finally {
                              setAccountActionBusy(null);
                            }
                          }}
                          className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Réactiver
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={accountActionBusy !== null}
                          onClick={() => {
                            setConfirmDeactivate((v) => !v);
                            setConfirmDeleteAccount(false);
                          }}
                          className="min-h-[38px] px-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          Désactiver
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={accountActionBusy !== null}
                        onClick={() => {
                          setConfirmDeleteAccount((v) => !v);
                          setConfirmDeactivate(false);
                          setDeleteConfirmText('');
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer
                      </button>
                    </div>

                    {confirmDeactivate && !isDeactivated && (
                      <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 space-y-2">
                        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                          Désactiver temporairement votre compte ?
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={accountActionBusy !== null}
                            onClick={async () => {
                              setAccountActionBusy('deactivate');
                              try {
                                await deactivateAccount();
                                setConfirmDeactivate(false);
                              } finally {
                                setAccountActionBusy(null);
                              }
                            }}
                            className="min-h-[36px] px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-60"
                          >
                            {accountActionBusy === 'deactivate' ? '...' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeactivate(false)}
                            className="min-h-[36px] px-3.5 rounded-lg bg-white dark:bg-slate-900 text-xs font-semibold"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}

                    {confirmDeleteAccount && (
                      <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 space-y-2">
                        <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                          Tapez <strong>SUPPRIMER</strong> pour confirmer :
                        </p>
                        <input
                          type="text"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder="SUPPRIMER"
                          className="w-full sm:w-48 h-9 px-3 text-xs rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-950"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={accountActionBusy !== null || deleteConfirmText.trim().toUpperCase() !== 'SUPPRIMER'}
                            onClick={async () => {
                              setAccountActionBusy('delete');
                              try {
                                await permanentlyDeleteAccount();
                                setConfirmDeleteAccount(false);
                              } finally {
                                setAccountActionBusy(null);
                              }
                            }}
                            className="min-h-[36px] px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                          >
                            {accountActionBusy === 'delete' ? '...' : 'Supprimer'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteAccount(false);
                              setDeleteConfirmText('');
                            }}
                            className="min-h-[36px] px-3.5 rounded-lg bg-white dark:bg-slate-900 text-xs font-semibold"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </details>

                {/* Déconnexion */}
                <button
                  type="button"
                  onClick={logout}
                  className="w-full px-5 py-3.5 flex items-center justify-center gap-2 text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Déconnexion
                </button>
              </div>
            </section>
          </div>

          {/* Informations de la boutique (repliable) */}
          {myShop && (
            <details className="group lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <summary className="list-none cursor-pointer px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <Store className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Modifier les informations de ma boutique
                  </span>
                </div>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="px-2 pb-2">
                <ShopSettingsCard />
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
