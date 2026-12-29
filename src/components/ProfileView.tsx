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
  ExternalLink,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  UserX,
  Users,
  ShieldAlert,
  Play,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { NotificationItem, Order, PaymentMethod, RoleChangeRequest } from '../types/shopconnect';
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
import { PWAInstallButton } from './PWAInstallButton';
import type { GeoCoords } from './ClientLocationQrCard';
import {
  isAppleDevice,
  probeMediaPermission,
  querySinglePermission,
  type PermissionStatusState,
} from '../utils/mediaPermissions';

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
    toggleTheme,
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

  const [subTab, setSubTab] = useState<'account' | 'orders' | 'courier' | 'merchant' | 'subscription' | 'upgrade' | 'admin' | 'notifications' | 'settings'>('orders');
  const [roleRequests, setRoleRequests] = useState<RoleChangeRequest[]>([]);
  const [requestShopName, setRequestShopName] = useState('');
  const [requestMotivation, setRequestMotivation] = useState('');
  const [submittingRoleReq, setSubmittingRoleReq] = useState(false);
  const [displayName, setDisplayName] = useState(userProfile?.displayName || firebaseUser?.displayName || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [city, setCity] = useState(userProfile?.city || 'Dakar');
  const [region, setRegion] = useState(userProfile?.region || inferRegionFromCity(userProfile?.city || 'Dakar') || 'Dakar');
  const [department, setDepartment] = useState(userProfile?.department || '');
  const [commune, setCommune] = useState(userProfile?.commune || '');
  const [quartier, setQuartier] = useState(userProfile?.quartier || '');
  const [address, setAddress] = useState(userProfile?.address || '');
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
  const swipeStartRef = React.useRef<{ x: number; y: number } | null>(null);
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
      setDisplayName(userProfile.displayName || firebaseUser?.displayName || '');
      setPhone(userProfile.phone || '');
      const nextCity = userProfile.city || 'Dakar';
      setCity(nextCity);
      setRegion(userProfile.region || inferRegionFromCity(nextCity) || 'Dakar');
      setDepartment(userProfile.department || '');
      setCommune(userProfile.commune || '');
      setQuartier(userProfile.quartier || '');
      setAddress(userProfile.address || '');
    }
  }, [userProfile, firebaseUser]);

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
      setSubTab('merchant');
    } else if (subTab === 'subscription' && userProfile.role !== 'merchant') {
      setSubTab('orders');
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

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <UserIcon className="w-10 h-10 text-emerald-600 mx-auto" />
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier votre profil.', 'info');
      return;
    }
    const cleanName = clampStr(displayName, 80);
    if (!cleanName) {
      notifyToast('Le nom complet est obligatoire.', 'error');
      return;
    }
    const derivedCity = clampStr(commune || department || city || region, 80) || 'Dakar';
    await updateUserProfile({
      displayName: cleanName,
      phone,
      city: derivedCity,
      region: clampStr(region, 80),
      department: clampStr(department, 80),
      commune: clampStr(commune, 80),
      quartier: clampStr(quartier, 100),
      address,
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

  const SWIPE_SEQUENCE = [
    { key: 'accueil', label: 'Accueil' },
    { key: 'orders', label: 'Commandes' },
    { key: 'merchant', label: 'Tableau de bord' },
    { key: 'notifications', label: 'Notifications' },
    { key: 'messages', label: 'Messages' },
    { key: 'account', label: 'Profil' },
  ] as const;

  const currentSwipeIndex = SWIPE_SEQUENCE.findIndex((item) => item.key === subTab);
  const activateSwipeTarget = (targetKey: (typeof SWIPE_SEQUENCE)[number]['key']) => {
    if (targetKey === 'accueil') {
      setActiveTab('accueil');
    } else if (targetKey === 'messages') {
      setActiveTab('messages');
    } else {
      setSubTab(targetKey);
    }
  };

  const handleTouchStartSwipe = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-swipe="true"]')) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEndSwipe = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const idx = currentSwipeIndex >= 0 ? currentSwipeIndex : 1;
    if (dx < 0 && idx < SWIPE_SEQUENCE.length - 1) {
      activateSwipeTarget(SWIPE_SEQUENCE[idx + 1].key);
    } else if (dx > 0 && idx > 0) {
      activateSwipeTarget(SWIPE_SEQUENCE[idx - 1].key);
    }
  };

  const isDeactivated = userProfile?.accountStatus === 'deactivated';
  const availableDepartments = getDepartments(region);
  const availableCommunes = getCommunes(region, department);
  const availableQuartiers = getQuartiers(region, department, commune);

  return (
    <div
      onTouchStart={handleTouchStartSwipe}
      onTouchEnd={handleTouchEndSwipe}
      className="space-y-6 touch-pan-y"
    >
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

      {/* User Summary Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {accountPhotoUrl ? (
            <img
              src={accountPhotoUrl}
              alt={userProfile?.displayName || 'Profil'}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold text-lg">
              {(userProfile?.displayName || 'U').slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {userProfile?.displayName || firebaseUser.displayName || 'Utilisateur'}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
              <span>{firebaseUser.email}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-emerald-600 uppercase">
                {isAdmin
                  ? 'Administrateur'
                  : userProfile?.role === 'courier'
                    ? 'Livreur · Achat & Vente'
                    : 'Compte unifié · Achat & Vente'}
              </span>
            </div>
            {(userProfile?.quartier || userProfile?.commune || userProfile?.city) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                <MapPin className="w-3 h-3 text-emerald-600 shrink-0" />
                {[userProfile.quartier, userProfile.commune, userProfile.region || userProfile.city]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {myShop && (
            <button
              type="button"
              onClick={() => setSelectedShopView(myShop)}
              className="px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <Store className="w-4 h-4" />
              Ma boutique publique
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
            className="glass-icon-btn h-10 px-4 text-xs font-semibold gap-2 whitespace-nowrap"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="glass-icon-btn h-10 px-4 text-xs font-semibold gap-2 whitespace-nowrap text-rose-600 dark:text-rose-400"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </section>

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

      {/* Sticky Sub-Tabs that follow page scroll */}
      <div
        className="sticky top-14 md:top-16 z-20 -mx-3 sm:-mx-5 lg:-mx-6 px-3 sm:px-5 lg:px-6 py-2 bg-slate-50/85 dark:bg-slate-950/85 backdrop-blur-xl border-b border-slate-200/60 dark:border-slate-800/60 space-y-1.5"
        data-no-swipe="true"
      >
        <div className="flex items-center overflow-x-auto no-scrollbar pb-0.5">
          <div className="glass-pill inline-flex items-center gap-1 p-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('accueil')}
              className="glass-pill-item inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Accueil
            </button>
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                subTab === 'orders'
                  ? 'glass-pill-active font-bold'
                  : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              Commandes ({myPurchases.length})
            </button>
            {(userProfile?.role === 'courier' || myDeliveries.length > 0) && (
              <button
                type="button"
                onClick={() => setSubTab('courier')}
                className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                  subTab === 'courier'
                    ? 'glass-pill-active font-bold'
                    : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Truck className="w-4 h-4" />
                Livraisons ({myDeliveries.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setSubTab('merchant')}
              className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                subTab === 'merchant'
                  ? 'glass-pill-active font-bold'
                  : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Store className="w-4 h-4" />
              Tableau de bord
            </button>
            {userProfile?.role === 'merchant' && (
              <button
                type="button"
                onClick={() => setSubTab('subscription')}
                className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                  subTab === 'subscription'
                    ? 'bg-emerald-600 text-white font-bold'
                    : !freeLaunchMode && merchantSubscription?.access && !merchantSubscription.access.allowed
                      ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 font-semibold'
                      : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                {freeLaunchMode ? 'Gratuit (Lancement)' : 'Mon abonnement'}
                {!freeLaunchMode && merchantSubscription?.access?.state === 'trial_active' && (
                  <span className="font-mono-num text-[11px] opacity-80">
                    (Essai {merchantSubscription.access.daysRemaining}j)
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSubTab('notifications')}
              className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                subTab === 'notifications'
                  ? 'glass-pill-active font-bold'
                  : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Bell className="w-4 h-4" />
              Notifications ({notifications.filter((n) => !n.read).length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('account')}
              className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                subTab === 'account'
                  ? 'glass-pill-active font-bold'
                  : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserIcon className="w-4 h-4" />
              Profil
            </button>
            <button
              type="button"
              onClick={() => setSubTab('settings')}
              className={`glass-pill-item inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap ${
                subTab === 'settings'
                  ? 'glass-pill-active font-bold'
                  : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" />
              Paramètres
            </button>
          </div>
        </div>
        <p className="sm:hidden text-[11px] text-slate-400 flex items-center gap-1 px-1">
          <ChevronLeft className="w-3 h-3" />
          Glissez gauche / droite pour changer de rubrique
          <ChevronRight className="w-3 h-3" />
        </p>
      </div>

      {/* Tab Contents */}
      {subTab === 'orders' && canBuy && (
        <div className="space-y-4">
          <ClientLocationQrCard
            title="QR Code de localisation client"
            subtitle="Partagez ce QR Code avec le livreur ou la boutique pour qu’ils trouvent votre position exacte."
            lat={clientGeo?.lat}
            lng={clientGeo?.lng}
            address={address || userProfile?.address}
            city={city || userProfile?.city}
            locating={locatingClient}
            onCaptureGps={async () => {
              setLocatingClient(true);
              try {
                const coords = await requestBrowserLocation();
                setClientGeo(coords);
                try {
                  localStorage.setItem(`shopconnect_client_geo_${firebaseUser.uid}`, JSON.stringify(coords));
                } catch {
                  // ignore storage errors
                }
                notifyToast('Position GPS enregistrée sur votre QR Code !', 'success');
              } catch (err) {
                notifyToast(err instanceof Error ? err.message : 'Localisation impossible', 'error');
              } finally {
                setLocatingClient(false);
              }
            }}
          />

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
                    (order.paymentStatus === 'pending' || order.paymentStatus === 'failed') &&
                    (() => {
                      const matchedShop = shops.find((s) => s.id === order.shopId);
                      let validWaveUrl = '';
                      const rawWaveUrl = matchedShop?.waveBusinessUrl?.trim() || '';
                      if (rawWaveUrl) {
                        try {
                          const parsed = new URL(rawWaveUrl);
                          if (
                            parsed.protocol === 'https:' &&
                            (parsed.hostname === 'pay.wave.com' || parsed.hostname === 'checkout.wave.com')
                          ) {
                            validWaveUrl = rawWaveUrl;
                          }
                        } catch {
                          // ignore invalid url
                        }
                      }
                      return (
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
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
                            {validWaveUrl && (
                              <a
                                href={validWaveUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Payer via Wave Business
                              </a>
                            )}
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
                      );
                    })()}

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

      {subTab === 'merchant' && canPublish && <MerchantDashboard />}
      {subTab === 'subscription' && userProfile?.role === 'merchant' && <SubscriptionView />}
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
                  <article
                    key={n.id}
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
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'account' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveProfile}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-2xl space-y-4"
          >
          <h3 className="text-base font-bold">Informations personnelles</h3>
          <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            {accountPhotoUrl ? (
              <img
                src={accountPhotoUrl}
                alt={userProfile?.displayName || 'Profil'}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold text-lg">
                {(userProfile?.displayName || 'U').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Photo de profil du compte
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5" />
                  {uploadingAvatar ? 'Envoi...' : 'Changer ma photo'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingAvatar}
                    className="hidden"
                    onChange={handleProfilePhotoUpload}
                  />
                </label>
                {myShop && accountPhotoUrl && myShop.logoUrl !== accountPhotoUrl && (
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
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    Appliquer à ma boutique
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Nom complet</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Téléphone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+221 77 ..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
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
              <label className="block text-xs text-slate-500 mb-1">Type de compte</label>
              <div className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 font-semibold">
                {isAdmin
                  ? 'Administrateur (Accès complet)'
                  : userProfile?.role === 'courier'
                    ? 'Livreur · Compte unifié'
                    : 'Compte unifié (Acheter & Vendre)'}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Un seul compte vous permet d’acheter des produits et de publier les vôtres.
              </p>
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Adresse de livraison par défaut</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Ex : Sacré-Cœur 3, Villa 45"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <Check className="w-4 h-4" />
            Enregistrer mes informations
          </button>
          </form>
          <ServiceAccountCard />
        </div>
      )}

      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <PWAInstallButton variant="settings" />
          {/* Apparence & Thème */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sun className="w-4 h-4 text-emerald-600" />
              <h3 className="text-base font-bold">Apparence</h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setThemeMode('light');
                  if (firebaseUser.emailVerified) {
                    void updateUserProfile({ themePreference: 'light' });
                  }
                }}
                className={`p-3.5 rounded-xl border text-left transition-colors flex items-center gap-3 ${
                  theme === 'light'
                    ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <Sun className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">Clair</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setThemeMode('dark');
                  if (firebaseUser.emailVerified) {
                    void updateUserProfile({ themePreference: 'dark' });
                  }
                }}
                className={`p-3.5 rounded-xl border text-left transition-colors flex items-center gap-3 ${
                  theme === 'dark'
                    ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <Moon className="w-5 h-5 text-indigo-400 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">Sombre</p>
                </div>
              </button>
            </div>
          </section>

          {/* Paiement par défaut */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-600" />
              <h3 className="text-base font-bold">Paiement par défaut</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(['wave', 'cod'] as PaymentMethod[]).map((method) => {
                const active = userPreferences.defaultPaymentMethod === method;
                const info = PAYMENT_METHOD_LABELS[method];
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      updateUserPreferences({ defaultPaymentMethod: method });
                      notifyToast(`Paiement favori : ${info.label}`, 'success');
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{info.label}</p>
                      <p className="text-[11px] text-slate-500 truncate">{info.subtitle}</p>
                    </div>
                    {active && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Service client */}
          <section className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 lg:col-span-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Service client
                </h3>
                <p className="text-sm font-mono-num font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                  78 968 16 83
                </p>
              </div>
            </div>
            <a
              href="tel:+221789681683"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Phone className="w-4 h-4" />
              Contacter le service client
            </a>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 lg:col-span-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {myShop ? 'Gérer ma boutique & mon tableau de bord' : 'Ouvrir ma boutique commerçant'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Votre compte unifié permet d’acheter et de vendre librement sur CHOP-CONNECT.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (myShop ? setSubTab('merchant') : setActiveTab('publier'))}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Store className="w-4 h-4" />
              {myShop ? 'Ouvrir mon tableau de bord' : 'Créer ma boutique'}
            </button>
          </section>

          {/* Rapprochement sécurisé des contacts (opt-in) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 lg:col-span-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Découvrir les commerçants de mes contacts (optionnel)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Confidentialité stricte : vos numéros sont hachés localement (SHA-256) sur cet appareil. Aucun carnet d’adresses brut n’est envoyé, stocké ni exposé.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                            ? `${res.addedCount} contact(s) rapproché(s) localement de façon sécurisée.`
                            : 'Aucun nouveau numéro sélectionné.',
                          res.addedCount > 0 ? 'success' : 'info',
                        );
                      } else {
                        setShowManualPhones(true);
                        notifyToast(
                          'Votre navigateur ne propose pas le sélecteur de contacts. Saisissez les numéros ci-dessous.',
                          'info',
                        );
                      }
                    } catch (err) {
                      notifyToast(getFriendlyErrorMessage(err, 'Accès aux contacts annulé.'), 'info');
                    } finally {
                      setContactBusy(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Users className="w-3.5 h-3.5" />
                  {supportsContactPickerApi() ? 'Autoriser et choisir des contacts' : 'Ajouter des numéros'}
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
                      notifyToast('Empreintes de contacts supprimées de cet appareil.', 'info');
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    Retirer
                  </button>
                )}
              </div>
            </div>

            {matchedContactHashes.size > 0 && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {matchedContactHashes.size} empreinte(s) SHA-256 active(s) uniquement sur votre appareil pour le fil intelligent.
              </p>
            )}

            {(showManualPhones || !supportsContactPickerApi()) && (
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  type="text"
                  value={manualPhonesInput}
                  onChange={(e) => setManualPhonesInput(e.target.value)}
                  placeholder="Numéros séparés par des virgules (ex : 77 123 45 67, 78 ...)"
                  className="flex-1 min-w-0 px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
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
                      notifyToast(`${res.addedCount} numéro(s) haché(s) localement.`, 'success');
                    } catch {
                      notifyToast('Impossible de traiter ces numéros.', 'error');
                    } finally {
                      setContactBusy(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 shrink-0"
                >
                  Hacher & activer
                </button>
              </div>
            )}
          </section>

          <ShopSettingsCard />

          {isAdmin && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 lg:col-span-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Administration
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Gérer les boutiques, utilisateurs, signalements et abonnements.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('admin')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-4 h-4" />
                Ouvrir l’administration
              </button>
            </section>
          )}

          {/* Autorisation des notifications */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Bell className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Autorisation des notifications</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Recevez des alertes pour vos messages, commandes et nouveaux produits des boutiques suivies.
                </p>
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
                className={`px-4 py-2 rounded-xl text-xs font-semibold shrink-0 transition-colors disabled:opacity-50 ${
                  notificationPermission === 'granted'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {permBusy === 'notifications'
                  ? 'Activation...'
                  : notificationPermission === 'granted'
                    ? 'Notifications autorisées'
                    : notificationPermission === 'denied'
                      ? 'Notifications bloquées'
                      : notificationPermission === 'unsupported'
                        ? 'Indisponible'
                        : 'Autoriser les notifications'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {(
                [
                  {
                    key: 'messages' as const,
                    label: 'Messages',
                    desc: 'Nouveaux messages reçus',
                    icon: MessageSquare,
                    enabled: notificationPrefs.messages,
                  },
                  {
                    key: 'orders' as const,
                    label: 'Commandes',
                    desc: 'Nouvelles commandes et statuts',
                    icon: ShoppingBag,
                    enabled: notificationPrefs.orders,
                  },
                  {
                    key: 'followedProducts' as const,
                    label: 'Boutiques suivies',
                    desc: 'Nouveau produit publié',
                    icon: Store,
                    enabled: notificationPrefs.followedProducts,
                  },
                ]
              ).map((pref) => {
                const Icon = pref.icon;
                return (
                  <button
                    key={pref.key}
                    type="button"
                    aria-pressed={pref.enabled}
                    onClick={() => updateNotificationPrefs({ [pref.key]: !pref.enabled })}
                    className={`flex items-center justify-between gap-2.5 p-3 rounded-xl border text-left transition-colors ${
                      pref.enabled
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          pref.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {pref.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {pref.desc}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        pref.enabled
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                      }`}
                    >
                      {pref.enabled && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Autorisations appareil (Caméra, Micro, Appels, GPS) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 lg:col-span-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-base font-bold">Autorisations appareil</h3>
                </div>
              </div>
              <button
                type="button"
                disabled={permBusy !== null}
                onClick={async () => {
                  setPermBusy('all');
                  try {
                    await probeMediaPermission('both');
                    setPermStates((prev) => ({ ...prev, camera: 'granted', microphone: 'granted' }));
                    notifyToast('Caméra, microphone et appels autorisés !', 'success');
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Autorisation refusée';
                    notifyToast(msg, 'error');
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
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
              >
                {permBusy === 'all' ? 'Demande en cours...' : 'Tout autoriser (Caméra & Micro)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'notifications' as const,
                    label: 'Notifications',
                    desc: 'Messages, commandes & nouveaux produits suivis',
                    icon: Bell,
                    state: notificationPermission,
                    onRequest: async () => {
                      setPermBusy('notifications');
                      try {
                        await requestNotificationPermission();
                      } finally {
                        setPermBusy(null);
                      }
                    },
                  },
                  {
                    id: 'camera' as const,
                    label: 'Caméra',
                    desc: 'Photos & vidéos produits, appels vidéo',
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
                    desc: 'Notes vocales & appels audio/vidéo',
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
                    id: 'all' as const,
                    label: 'Appels audio/vidéo',
                    desc: 'Appels directs WebRTC (Apple, Android, PC)',
                    icon: Phone,
                    state:
                      permStates.camera === 'granted' && permStates.microphone === 'granted'
                        ? ('granted' as PermissionStatusState)
                        : permStates.camera === 'denied' || permStates.microphone === 'denied'
                          ? ('denied' as PermissionStatusState)
                          : ('prompt' as PermissionStatusState),
                    onRequest: async () => {
                      setPermBusy('all');
                      try {
                        await probeMediaPermission('both');
                        setPermStates((prev) => ({ ...prev, camera: 'granted', microphone: 'granted' }));
                        notifyToast('Appels audio & vidéo autorisés !', 'success');
                      } catch (err) {
                        notifyToast(err instanceof Error ? err.message : 'Accès appels refusé', 'error');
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
                    },
                  },
                  {
                    id: 'geolocation' as const,
                    label: 'Localisation GPS',
                    desc: 'QR Code client & point de livraison',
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
                        : 'À autoriser';
                const statusTone =
                  item.state === 'granted'
                    ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60'
                    : item.state === 'denied'
                      ? 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50'
                      : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800';
                return (
                  <div
                    key={item.label}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                          <Icon className="w-3.5 h-3.5 text-emerald-600" />
                          {item.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${statusTone}`}>
                          {statusText}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      disabled={permBusy !== null || item.state === 'unsupported'}
                      onClick={() => void item.onRequest()}
                      className="w-full py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      {permBusy === item.id ? 'Activation...' : item.state === 'granted' ? 'Vérifier à nouveau' : 'Autoriser'}
                    </button>
                  </div>
                );
              })}
            </div>

            {isAppleDevice() && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
                <strong>Apple / iOS &amp; macOS Safari :</strong> si une autorisation reste bloquée, touchez{' '}
                <strong>« AA »</strong> dans la barre d’adresse → <strong>Réglages du site web</strong> (ou ouvrez{' '}
                <em>Réglages → Safari → Caméra / Microphone / Position</em>) et choisissez <strong>Autoriser</strong>.
              </p>
            )}
          </section>

          {/* Confidentialité & Sécurité */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 lg:col-span-2">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-600" />
                <h3 className="text-base font-bold">Sécurité & Données</h3>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <MailCheck className="w-3.5 h-3.5 text-emerald-600" />
                      Vérification de l’adresse e-mail
                    </p>
                    <p className="text-[11px] text-slate-500">{firebaseUser.email}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {firebaseUser.emailVerified ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold">
                        E-mail vérifié
                      </span>
                    ) : (
                      <>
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
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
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
                          className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                        >
                          Renvoyer le lien
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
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
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Réinitialiser le mot de passe
                  </button>
                )}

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
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exporter mes données
                </button>

                {canBuy && cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCart();
                      notifyToast('Panier vidé', 'info');
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Vider le panier ({cartItems.reduce((s, i) => s + i.quantity, 0)})
                  </button>
                )}
              </div>
            </div>

            {/* Utilisateurs bloqués */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-600" />
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  Utilisateurs bloqués ({userProfile?.blockedUserIds?.length || 0})
                </h4>
              </div>
              {!userProfile?.blockedUserIds || userProfile.blockedUserIds.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Aucun utilisateur bloqué dans votre messagerie.
                </p>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {userProfile.blockedUserIds.map((blockedId) => {
                    const conv = conversations.find((c) => c.participantIds.includes(blockedId));
                    const label = conv?.participantNames?.[blockedId] || conv?.shopName || `Utilisateur ${blockedId.slice(0, 8)}`;
                    return (
                      <div
                        key={blockedId}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <span className="font-medium truncate">{label}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const next = (userProfile.blockedUserIds || []).filter((id) => id !== blockedId);
                            void updateUserProfile({ blockedUserIds: next });
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold hover:bg-white dark:hover:bg-slate-900 shrink-0"
                        >
                          Débloquer
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Cycle de vie du compte : Désactivation temporaire & Suppression définitive */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2">
                <UserX className="w-4 h-4 text-rose-600" />
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  Gestion du compte
                </h4>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                La <strong>déconnexion</strong> conserve votre compte et vos publications visibles. La <strong>désactivation</strong> masque temporairement votre boutique et vos produits jusqu’à votre retour. La <strong>suppression définitive</strong> anonymise vos données personnelles et retire vos publications.
              </p>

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
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Réactiver mon compte
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={accountActionBusy !== null}
                    onClick={() => {
                      setConfirmDeactivate((v) => !v);
                      setConfirmDeleteAccount(false);
                    }}
                    className="px-4 py-2 rounded-xl border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Désactiver temporairement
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
                  className="px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Supprimer définitivement
                </button>
              </div>

              {confirmDeactivate && !isDeactivated && (
                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 space-y-2.5">
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Confirmer la désactivation temporaire de votre compte ?
                  </p>
                  <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                    Votre boutique et vos produits seront masqués jusqu’à ce que vous vous reconnectiez et cliquiez sur « Réactiver ».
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
                      className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-60"
                    >
                      {accountActionBusy === 'deactivate' ? 'Désactivation...' : 'Oui, désactiver'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeactivate(false)}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              )}

              {confirmDeleteAccount && (
                <div className="p-4 rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 space-y-2.5">
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    Action irréversible — Suppression définitive du compte
                  </p>
                  <p className="text-[11px] text-rose-800/90 dark:text-rose-300/90">
                    Saisissez <strong>SUPPRIMER</strong> ci-dessous pour anonymiser vos données personnelles, masquer votre boutique/produits et supprimer votre compte d’authentification.
                  </p>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Tapez SUPPRIMER"
                    className="w-full sm:w-56 px-3 py-2 text-xs rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-950"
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
                      className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {accountActionBusy === 'delete' ? 'Suppression...' : 'Confirmer la suppression'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteAccount(false);
                        setDeleteConfirmText('');
                      }}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
