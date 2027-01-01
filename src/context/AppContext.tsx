import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  googleProvider,
  logFirestoreError,
  OperationType,
} from '../firebase';
import { uploadToFreeCloudStorage } from '../utils/freeStorage';
import type {
  CartItem,
  Conversation,
  MainTab,
  MerchantSubscriptionSummary,
  NotificationItem,
  Order,
  Product,
  Shop,
  StoredMediaFile,
  UserPreferences,
  UserProfile,
  UserRole,
} from '../types/shopconnect';
import {
  DEFAULT_FREE_LAUNCH_MODE,
  DEFAULT_WAVE_PAYMENTS_ENABLED,
} from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_SHOP_PLACEHOLDER,
  DEMO_SHOP_IDS,
  formatXOF,
  getApiUrl,
  getFriendlyErrorMessage,
  hasApiBackend,
  isDemoProduct,
  isDemoShop,
  sanitizeId,
} from '../utils/format';
import { useRealtimeSocket } from '../hooks/useRealtimeSocket';
import type { SocketSignalEvent } from '../hooks/useRealtimeSocket';
import { loadOrInitializeMerchantSubscriptionClient } from '../utils/subscriptionClient';
import {
  DEFAULT_NOTIFICATION_PREFS,
  getNotificationPermissionState,
  loadNotificationPrefs,
  loadSeenProductIds,
  requestBrowserNotificationPermission,
  saveNotificationPrefs,
  saveSeenProductIds,
  showBrowserNotification,
  type NotificationCategoryPrefs,
} from '../utils/browserNotifications';
import type { PermissionStatusState } from '../utils/mediaPermissions';
import {
  clearContactMatchData,
  hashPhoneSha256,
  loadMatchedContactHashes,
} from '../utils/contactMatch';
import { inferRegionFromCity } from '../data/senegalLocations';

function getTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string' || typeof val === 'number') {
    const t = new Date(val).getTime();
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

interface ToastMessage {
  id: string;
  title: string;
  tone: 'success' | 'error' | 'info';
}

interface AppContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  canPublish: boolean;
  canBuy: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setThemeMode: (mode: 'light' | 'dark') => void;
  userPreferences: UserPreferences;
  updateUserPreferences: (patch: Partial<UserPreferences>) => void;
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;
  shops: Shop[];
  products: Product[];
  hasMoreProducts: boolean;
  loadingMoreProducts: boolean;
  loadMoreProducts: () => Promise<void>;
  firestoreProductIds: Set<string>;
  myShop: Shop | null;
  orders: Order[];
  hasMoreOrders: boolean;
  loadingMoreOrders: boolean;
  loadMoreOrders: () => Promise<void>;
  conversations: Conversation[];
  notifications: NotificationItem[];
  likedProductIds: Set<string>;
  followedShopIds: Set<string>;
  cartItems: CartItem[];
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  addToCart: (product: Product, qty?: number) => void;
  updateCartQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  selectedShopView: Shop | null;
  setSelectedShopView: (shop: Shop | null) => void;
  selectedMarketCity: string;
  setSelectedMarketCity: (city: string) => void;
  matchedContactHashes: Set<string>;
  refreshMatchedContactHashes: () => void;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  openChatWithMerchant: (shop: Shop, product?: Product) => Promise<void>;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  signInWithGoogle: (preferredRole?: UserRole) => Promise<void>;
  registerWithEmail: (params: {
    displayName: string;
    email: string;
    phone: string;
    password: string;
    role: UserRole;
    country?: string;
    region?: string;
    department?: string;
    commune?: string;
    quartier?: string;
    city?: string;
    lat?: number;
    lng?: number;
  }) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<{ emailVerified: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  resendEmailVerification: () => Promise<void>;
  reloadUserVerification: () => Promise<boolean>;
  logout: () => Promise<void>;
  deactivateAccount: () => Promise<void>;
  reactivateAccount: () => Promise<void>;
  permanentlyDeleteAccount: () => Promise<void>;
  updateUserProfile: (patch: Partial<UserProfile>) => Promise<void>;
  uploadMediaFile: (
    file: File,
    onProgress?: (percent: number) => void,
  ) => Promise<{ url: string; mediaType: 'image' | 'video' | 'voice' }>;
  storedFiles: StoredMediaFile[];
  refreshStoredFiles: () => Promise<void>;
  deleteStoredFile: (filename: string) => Promise<void>;
  toggleLikeProduct: (product: Product) => Promise<void>;
  toggleFollowShop: (shop: Shop) => Promise<void>;
  commissionRate: number;
  effectiveCommissionRate: number;
  freeLaunchMode: boolean;
  wavePaymentsEnabled: boolean;
  updateLaunchSettings: (patch: { freeLaunchMode?: boolean; wavePaymentsEnabled?: boolean }) => Promise<void>;
  merchantSubscription: MerchantSubscriptionSummary | null;
  merchantSubscriptionLoading: boolean;
  merchantSubscriptionError: string | null;
  refreshMerchantSubscription: () => Promise<void>;
  profileSubTabRequest: 'subscription' | 'orders' | 'dashboard' | 'notifications' | 'account' | 'settings' | null;
  clearProfileSubTabRequest: () => void;
  openSubscriptionTab: () => void;
  openProfileSubTab: (tab: 'subscription' | 'orders' | 'dashboard' | 'notifications' | 'account' | 'settings') => void;
  isSocketConnected: boolean;
  onlineUserIds: string[];
  sendSignal: (payload: Record<string, unknown>) => boolean;
  subscribeSignal: (cb: (ev: SocketSignalEvent) => void) => () => void;
  notificationPermission: PermissionStatusState;
  notificationPrefs: NotificationCategoryPrefs;
  requestNotificationPermission: () => Promise<PermissionStatusState>;
  updateNotificationPrefs: (patch: Partial<NotificationCategoryPrefs>) => void;
  notifyToast: (title: string, tone?: 'success' | 'error' | 'info') => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  dismissAllToasts: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const SHOPS_PAGE_SIZE = 20;
const PRODUCTS_PAGE_SIZE = 18;
const ORDERS_PAGE_SIZE = 15;
const CONVERSATIONS_PAGE_SIZE = 20;
const NOTIFICATIONS_PAGE_SIZE = 20;

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('shopconnect_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [activeTab, setActiveTab] = useState<MainTab>('accueil');
  const [firestoreShops, setFirestoreShops] = useState<Shop[]>([]);
  const [myOwnShop, setMyOwnShop] = useState<Shop | null>(null);
  const [publicProducts, setPublicProducts] = useState<Product[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [myOwnProducts, setMyOwnProducts] = useState<Product[]>([]);
  const [baseOrders, setBaseOrders] = useState<Order[]>([]);
  const [extraOrders, setExtraOrders] = useState<Order[]>([]);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [likedProductIds, setLikedProductIds] = useState<Set<string>>(new Set());
  const [followedShopIds, setFollowedShopIds] = useState<Set<string>>(new Set());
  const lastProductDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const productsUsingFallbackRef = React.useRef(false);
  const lastBuyerOrderDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const lastSellerOrderDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const lastCourierOrderDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const buyerOrdersFallbackRef = React.useRef(false);
  const sellerOrdersFallbackRef = React.useRef(false);
  const courierOrdersFallbackRef = React.useRef(false);
  const pendingFollowsRef = React.useRef<Set<string>>(new Set());
  const pendingLikesRef = React.useRef<Set<string>>(new Set());
  const [notificationPermission, setNotificationPermission] = useState<PermissionStatusState>(() =>
    getNotificationPermissionState(),
  );
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationCategoryPrefs>(() =>
    DEFAULT_NOTIFICATION_PREFS,
  );
  const notificationPrefsRef = React.useRef<NotificationCategoryPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const activeTabRef = React.useRef<MainTab>(activeTab);
  const followedShopIdsRef = React.useRef<Set<string>>(followedShopIds);
  const firebaseUserRef = React.useRef<User | null>(firebaseUser);
  const hydratedNotifIdsRef = React.useRef<Set<string> | null>(null);
  const hydratedConvVersionsRef = React.useRef<Map<string, string> | null>(null);
  const seenFollowedProdIdsRef = React.useRef<Set<string> | null>(null);
  const seenProdUidRef = React.useRef<string | null>(null);
  const publicProductsRef = React.useRef<Product[]>([]);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('shopconnect_cart');
      const parsed = saved ? (JSON.parse(saved) as CartItem[]) : [];
      return Array.isArray(parsed) ? parsed.filter((item) => !isDemoProduct(item?.product)) : [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [selectedShopView, setSelectedShopView] = useState<Shop | null>(null);
  const [selectedMarketCity, setSelectedMarketCityState] = useState<string>(() => {
    try {
      return localStorage.getItem('chopconnect_market_city') || 'all';
    } catch {
      return 'all';
    }
  });
  const setSelectedMarketCity = useCallback((city: string) => {
    const clean = (city || 'all').trim() || 'all';
    setSelectedMarketCityState(clean);
    try {
      localStorage.setItem('chopconnect_market_city', clean);
      localStorage.setItem('chopconnect_market_city_explicit', '1');
    } catch {
      // ignore storage quota errors
    }
  }, []);
  const [matchedContactHashes, setMatchedContactHashes] = useState<Set<string>>(() =>
    loadMatchedContactHashes(),
  );
  const refreshMatchedContactHashes = useCallback(() => {
    setMatchedContactHashes(loadMatchedContactHashes());
  }, []);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [commissionRate, setCommissionRate] = useState(0.05);
  const [freeLaunchMode, setFreeLaunchMode] = useState<boolean>(DEFAULT_FREE_LAUNCH_MODE);
  const [wavePaymentsEnabled, setWavePaymentsEnabled] = useState<boolean>(DEFAULT_WAVE_PAYMENTS_ENABLED);
  const effectiveCommissionRate = freeLaunchMode ? 0 : commissionRate;
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isAdminFlag, setIsAdminFlag] = useState(false);
  const [storedFiles, setStoredFiles] = useState<StoredMediaFile[]>([]);
  const [merchantSubscription, setMerchantSubscription] = useState<MerchantSubscriptionSummary | null>(null);
  const [merchantSubscriptionLoading, setMerchantSubscriptionLoading] = useState(false);
  const [merchantSubscriptionError, setMerchantSubscriptionError] = useState<string | null>(null);
  const [profileSubTabRequest, setProfileSubTabRequest] = useState<
    'subscription' | 'orders' | 'dashboard' | 'notifications' | 'account' | 'settings' | null
  >(null);

  const clearProfileSubTabRequest = useCallback(() => {
    setProfileSubTabRequest(null);
  }, []);

  const openProfileSubTab = useCallback(
    (tab: 'subscription' | 'orders' | 'dashboard' | 'notifications' | 'account' | 'settings') => {
      setProfileSubTabRequest(tab);
      setActiveTab('profil');
    },
    [],
  );

  const openSubscriptionTab = useCallback(() => {
    setProfileSubTabRequest('subscription');
    setActiveTab('profil');
  }, []);

  const refreshMerchantSubscription = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified) {
      return;
    }
    if (userProfile?.role !== 'merchant') {
      setMerchantSubscription(null);
      setMerchantSubscriptionError(null);
      return;
    }
    setMerchantSubscriptionLoading(true);
    try {
      const summary = await loadOrInitializeMerchantSubscriptionClient(db, currentUser.uid);
      setMerchantSubscriptionError(null);
      setMerchantSubscription(summary);
    } catch (err) {
      setMerchantSubscription(null);
      setMerchantSubscriptionError(
        getFriendlyErrorMessage(err, 'Impossible de charger ou initialiser votre essai gratuit.'),
      );
      logFirestoreError(err, OperationType.WRITE, `merchantSubscriptions/${currentUser.uid}`);
    } finally {
      setMerchantSubscriptionLoading(false);
    }
  }, [userProfile?.role]);

  const DEFAULT_PREFS: UserPreferences = {
    defaultPaymentMethod: 'wave',
  };

  const [userPreferences, setUserPreferences] = useState<UserPreferences>(DEFAULT_PREFS);

  useEffect(() => {
    const key = `shopconnect_prefs_${firebaseUser?.uid || 'guest'}`;
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<UserPreferences>;
        const safeMethod = parsed.defaultPaymentMethod === 'cod' ? 'cod' : 'wave';
        setUserPreferences({ defaultPaymentMethod: safeMethod });
      } else {
        setUserPreferences(DEFAULT_PREFS);
      }
    } catch {
      setUserPreferences(DEFAULT_PREFS);
    }
  }, [firebaseUser?.uid]);

  const updateUserPreferences = useCallback(
    (patch: Partial<UserPreferences>) => {
      const key = `shopconnect_prefs_${firebaseUser?.uid || 'guest'}`;
      setUserPreferences((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // ignore storage quota
        }
        return next;
      });
    },
    [firebaseUser?.uid],
  );

  const notifyToast = useCallback((title: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const notifyToastRef = React.useRef(notifyToast);
  useEffect(() => {
    notifyToastRef.current = notifyToast;
  }, [notifyToast]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    followedShopIdsRef.current = followedShopIds;
  }, [followedShopIds]);

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);

  useEffect(() => {
    notificationPrefsRef.current = notificationPrefs;
  }, [notificationPrefs]);

  useEffect(() => {
    setNotificationPermission(getNotificationPermissionState());
    const nextPrefs = loadNotificationPrefs(firebaseUser?.uid);
    setNotificationPrefs(nextPrefs);
    notificationPrefsRef.current = nextPrefs;

    hydratedNotifIdsRef.current = null;
    hydratedConvVersionsRef.current = null;
    if (firebaseUser?.uid) {
      seenProdUidRef.current = firebaseUser.uid;
      const stored = loadSeenProductIds(firebaseUser.uid);
      if (publicProductsRef.current.length > 0) {
        for (const p of publicProductsRef.current) stored.add(p.id);
        saveSeenProductIds(firebaseUser.uid, stored);
      }
      seenFollowedProdIdsRef.current = stored;
    } else {
      seenProdUidRef.current = null;
      seenFollowedProdIdsRef.current = null;
    }
  }, [firebaseUser?.uid]);

  const requestNotificationPermission = useCallback(async (): Promise<PermissionStatusState> => {
    const res = await requestBrowserNotificationPermission();
    setNotificationPermission(res.state);
    if (res.state === 'granted') {
      notifyToast('Notifications autorisées (messages, commandes et nouveaux produits suivis) !', 'success');
    } else if (res.message) {
      notifyToast(res.message, res.state === 'denied' ? 'error' : 'info');
    }
    return res.state;
  }, [notifyToast]);

  const updateNotificationPrefs = useCallback(
    (patch: Partial<NotificationCategoryPrefs>) => {
      setNotificationPrefs((prev) => {
        const next = { ...prev, ...patch };
        notificationPrefsRef.current = next;
        saveNotificationPrefs(firebaseUser?.uid, next);
        return next;
      });
    },
    [firebaseUser?.uid],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissAllToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const themeRef = React.useRef(theme);
  useEffect(() => {
    themeRef.current = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('shopconnect_theme', theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('shopconnect_cart', JSON.stringify(cartItems));
    } catch {
      // ignore storage quota errors
    }
  }, [cartItems]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentResult = params.get('payment');
    if (paymentResult === 'success') {
      notifyToast('Paiement confirmé ! Suivez votre commande dans Profil.', 'success');
      setActiveTab('profil');
    } else if (paymentResult === 'error') {
      notifyToast('Le paiement n’a pas abouti. Vous pouvez réessayer depuis votre panier.', 'error');
    }
    if (paymentResult) {
      params.delete('payment');
      params.delete('orderId');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
    const subscriptionReturn = params.get('subscription');
    if (subscriptionReturn === 'success' || subscriptionReturn === 'error') {
      setProfileSubTabRequest('subscription');
      setActiveTab('profil');
    }
  }, [notifyToast]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const setThemeMode = useCallback((mode: 'light' | 'dark') => {
    setTheme(mode);
  }, []);

  const {
    isConnected: isSocketConnected,
    onlineUserIds,
    sendSignal,
    subscribeSignal,
  } = useRealtimeSocket(
    firebaseUser?.uid,
    userProfile?.displayName || firebaseUser?.displayName,
  );

  const syncAuthenticatedUser = useCallback(async (user: User | null) => {
    setFirebaseUser(user);
    setAuthReady(true);
    if (!user) {
      setUserProfile(null);
      setMyOwnShop(null);
      setIsAdminFlag(false);
      setBaseOrders([]);
      setExtraOrders([]);
      setHasMoreOrders(false);
      setConversations([]);
      setNotifications([]);
      setActiveConversationId(null);
      setMerchantSubscription(null);
      setMerchantSubscriptionError(null);
      return;
    }

    const isBootstrapAdmin =
      user.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase() && user.emailVerified;

    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      setIsAdminFlag(isBootstrapAdmin || adminSnap.exists());
    } catch {
      setIsAdminFlag(isBootstrapAdmin);
    }

    const userRef = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        const resolvedPhoto = data.photoUrl || user.photoURL || '';
        const mergedProfile: UserProfile = {
          ...data,
          photoUrl: resolvedPhoto,
          displayName: data.displayName || user.displayName || '',
          email: data.email || user.email || '',
        };
        setUserProfile(mergedProfile);
        if (Array.isArray(data.likedProductIds)) {
          const nextLikes = new Set(data.likedProductIds);
          setLikedProductIds(nextLikes);
          try {
            localStorage.setItem(`shopconnect_likes_${user.uid}`, JSON.stringify(data.likedProductIds));
          } catch {
            // ignore
          }
        }
        if (Array.isArray(data.followedShopIds)) {
          const nextFollows = new Set(data.followedShopIds);
          setFollowedShopIds(nextFollows);
          try {
            localStorage.setItem(`shopconnect_follows_${user.uid}`, JSON.stringify(data.followedShopIds));
          } catch {
            // ignore
          }
        }
        if (!data.photoUrl && user.photoURL && user.emailVerified) {
          updateDoc(userRef, {
            photoUrl: clampStr(user.photoURL, 300),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        if (data.themePreference === 'dark' || data.themePreference === 'light') {
          setTheme(data.themePreference);
        }
      } else if (user.emailVerified) {
        let preferredRole: UserRole = 'client';
        let pendingPhone = '';
        let pendingName = '';
        let pendingRegion = '';
        let pendingCountry = '';
        let pendingDepartment = '';
        let pendingCommune = '';
        let pendingQuartier = '';
        let pendingCity = '';
        let pendingLat: number | undefined;
        let pendingLng: number | undefined;
        try {
          preferredRole = (localStorage.getItem('shopconnect_pending_role') as UserRole) || 'client';
          pendingPhone = localStorage.getItem('shopconnect_pending_phone') || '';
          pendingName = localStorage.getItem('shopconnect_pending_name') || '';
          pendingCountry = localStorage.getItem('shopconnect_pending_country') || '';
          pendingRegion = localStorage.getItem('shopconnect_pending_region') || '';
          pendingDepartment = localStorage.getItem('shopconnect_pending_department') || '';
          pendingCommune = localStorage.getItem('shopconnect_pending_commune') || '';
          pendingQuartier = localStorage.getItem('shopconnect_pending_quartier') || '';
          pendingCity = localStorage.getItem('shopconnect_pending_city') || '';
          const rawLat = Number(localStorage.getItem('shopconnect_pending_lat'));
          const rawLng = Number(localStorage.getItem('shopconnect_pending_lng'));
          if (Number.isFinite(rawLat) && Number.isFinite(rawLng) && rawLat >= -90 && rawLat <= 90 && rawLng >= -180 && rawLng <= 180) {
            pendingLat = Number(rawLat.toFixed(6));
            pendingLng = Number(rawLng.toFixed(6));
          }
        } catch {
          preferredRole = 'client';
        }
        const safeRole: UserRole = isBootstrapAdmin
          ? 'admin'
          : preferredRole === 'merchant' || preferredRole === 'courier'
            ? preferredRole
            : 'client';
        const resolvedName =
          clampStr(user.displayName || pendingName || user.email?.split('@')[0] || 'Utilisateur', 80) || 'Utilisateur';
        const resolvedPhone = clampStr(user.phoneNumber || pendingPhone || '', 30);
        const computedPhoneHash = resolvedPhone ? await hashPhoneSha256(resolvedPhone) : '';
        const resolvedCity = clampStr(pendingCity || pendingCommune || pendingRegion || 'Dakar', 80);
        const resolvedRegion = clampStr(pendingRegion || inferRegionFromCity(resolvedCity) || '', 80);
        const newProfile: UserProfile = {
          uid: user.uid,
          displayName: resolvedName,
          email: clampStr(user.email || '', 120),
          phone: resolvedPhone,
          role: safeRole,
          photoUrl: clampStr(user.photoURL || '', 300),
          ...(pendingCountry ? { country: clampStr(pendingCountry, 80) } : {}),
          city: resolvedCity,
          region: resolvedRegion,
          department: clampStr(pendingDepartment || '', 80),
          commune: clampStr(pendingCommune || '', 80),
          quartier: clampStr(pendingQuartier || '', 80),
          address: '',
          ...(pendingLat !== undefined && pendingLng !== undefined ? { lat: pendingLat, lng: pendingLng } : {}),
          ...(computedPhoneHash ? { phoneHash: computedPhoneHash } : {}),
          accountStatus: 'active',
          themePreference: themeRef.current,
          blockedUserIds: [],
          likedProductIds: [],
          followedShopIds: [],
        };
        await setDoc(userRef, {
          ...newProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        try {
          localStorage.removeItem('shopconnect_pending_role');
          localStorage.removeItem('shopconnect_pending_phone');
          localStorage.removeItem('shopconnect_pending_name');
          localStorage.removeItem('shopconnect_pending_country');
          localStorage.removeItem('shopconnect_pending_region');
          localStorage.removeItem('shopconnect_pending_department');
          localStorage.removeItem('shopconnect_pending_commune');
          localStorage.removeItem('shopconnect_pending_quartier');
          localStorage.removeItem('shopconnect_pending_city');
          localStorage.removeItem('shopconnect_pending_lat');
          localStorage.removeItem('shopconnect_pending_lng');
        } catch {
          // ignore
        }
        setUserProfile(newProfile);
      }
    } catch (err) {
      console.warn('Chargement profil utilisateur:', err);
    }
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      void syncAuthenticatedUser(user);
    });
    return unsub;
  }, [syncAuthenticatedUser]);

  // Auto-initialize / refresh 7-day free trial and subscription state only when free launch mode is disabled
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified || userProfile?.role !== 'merchant') {
      setMerchantSubscription(null);
      setMerchantSubscriptionError(null);
      return;
    }
    if (freeLaunchMode) {
      setMerchantSubscriptionError(null);
      return;
    }
    if (!hasApiBackend()) return;
    void refreshMerchantSubscription();
  }, [authReady, firebaseUser, userProfile?.role, freeLaunchMode, refreshMerchantSubscription]);

  // Helper: attach an indexed snapshot query with automatic fallback if composite index isn't deployed yet
  const subscribeWithIndexFallback = useCallback(
    (
      indexedQuery: Query<DocumentData>,
      fallbackQuery: Query<DocumentData>,
      onSnap: (snap: { docs: QueryDocumentSnapshot<DocumentData>[] }, usedFallback: boolean) => void,
      onFatal?: (err: unknown) => void,
    ) => {
      let active = true;
      let unsubCurrent: (() => void) | null = null;
      unsubCurrent = onSnapshot(
        indexedQuery,
        (snap) => {
          if (active) onSnap(snap, false);
        },
        (err) => {
          if (!active) return;
          if ((err as { code?: string }).code === 'failed-precondition') {
            console.warn('Index composite manquant ou en cours de création, repli sur requête bornée :', err.message);
            unsubCurrent = onSnapshot(
              fallbackQuery,
              (snap) => {
                if (active) onSnap(snap, true);
              },
              (fbErr) => {
                if (active) onFatal?.(fbErr);
              },
            );
          } else {
            onFatal?.(err);
          }
        },
      );
      return () => {
        active = false;
        unsubCurrent?.();
      };
    },
    [],
  );

  // Public Catalog Listeners (shops & products bounded with deterministic cursor pagination)
  useEffect(() => {
    const shopsIndexedQ = query(
      collection(db, 'shops'),
      where('isActive', '==', true),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(SHOPS_PAGE_SIZE),
    );
    const shopsFallbackQ = query(
      collection(db, 'shops'),
      where('isActive', '==', true),
      limit(SHOPS_PAGE_SIZE),
    );
    const unsubShops = subscribeWithIndexFallback(
      shopsIndexedQ,
      shopsFallbackQ,
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...(d.data() as Shop), id: d.id }));
        setFirestoreShops(rows);
      },
      (err) => {
        console.warn('Lecture boutiques:', err instanceof Error ? err.message : err);
      },
    );

    const productsIndexedQ = query(
      collection(db, 'products'),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(PRODUCTS_PAGE_SIZE),
    );
    const productsFallbackQ = query(
      collection(db, 'products'),
      where('status', '==', 'active'),
      limit(PRODUCTS_PAGE_SIZE),
    );
    const unsubProducts = subscribeWithIndexFallback(
      productsIndexedQ,
      productsFallbackQ,
      (snap, usedFallback) => {
        productsUsingFallbackRef.current = usedFallback;
        const rows = snap.docs.map((d) => ({ ...(d.data() as Product), id: d.id }));
        const prevEmpty = publicProductsRef.current.length === 0;
        publicProductsRef.current = rows;
        setPublicProducts(rows);
        lastProductDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMoreProducts(!usedFallback && snap.docs.length === PRODUCTS_PAGE_SIZE);

        const activeUser = firebaseUserRef.current;
        if (activeUser && activeUser.uid === seenProdUidRef.current) {
          if (!seenFollowedProdIdsRef.current || prevEmpty) {
            const seeded = seenFollowedProdIdsRef.current ?? loadSeenProductIds(activeUser.uid);
            for (const p of rows) seeded.add(p.id);
            seenFollowedProdIdsRef.current = seeded;
            saveSeenProductIds(activeUser.uid, seeded);
          } else {
            const seen = seenFollowedProdIdsRef.current;
            const freshFollowed: Product[] = [];
            let dirty = false;
            for (const p of rows) {
              if (!seen.has(p.id)) {
                seen.add(p.id);
                dirty = true;
                if (
                  p.ownerId !== activeUser.uid &&
                  followedShopIdsRef.current.has(p.shopId) &&
                  notificationPrefsRef.current.followedProducts
                ) {
                  freshFollowed.push(p);
                }
              }
            }
            if (dirty) {
              saveSeenProductIds(activeUser.uid, seen);
            }
            for (const p of freshFollowed.slice(0, 3)) {
              const titleText = clampStr(`Nouveau produit · ${p.shopName || 'Boutique suivie'}`, 120);
              const bodyText = clampStr(`${p.title} — ${formatXOF(p.price)}`, 300);
              notifyToastRef.current(`${titleText} : ${p.title}`, 'info');
              showBrowserNotification({
                title: titleText,
                body: bodyText,
                tag: `followed_prod_${p.id}`,
                onClick: () => setActiveTab('accueil'),
              });
              if (activeUser.emailVerified) {
                const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
                setDoc(doc(db, 'notifications', notifId), {
                  id: notifId,
                  recipientId: activeUser.uid,
                  senderId: activeUser.uid,
                  title: titleText,
                  body: bodyText,
                  type: 'system',
                  linkTab: 'accueil',
                  read: false,
                  createdAt: serverTimestamp(),
                }).catch(() => {});
              }
            }
          }
        }
      },
      (err) => {
        console.warn('Lecture produits:', err instanceof Error ? err.message : err);
      },
    );

    const unsubSettings = onSnapshot(
      doc(db, 'platformSettings', 'global'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const rate = Number(data.commissionRate);
          if (Number.isFinite(rate) && rate >= 0 && rate <= 0.3) {
            setCommissionRate(rate);
          }
          setFreeLaunchMode(typeof data.freeLaunchMode === 'boolean' ? data.freeLaunchMode : DEFAULT_FREE_LAUNCH_MODE);
          setWavePaymentsEnabled(typeof data.wavePaymentsEnabled === 'boolean' ? data.wavePaymentsEnabled : DEFAULT_WAVE_PAYMENTS_ENABLED);
        } else {
          setFreeLaunchMode(DEFAULT_FREE_LAUNCH_MODE);
          setWavePaymentsEnabled(DEFAULT_WAVE_PAYMENTS_ENABLED);
        }
      },
      () => {},
    );

    return () => {
      unsubShops();
      unsubProducts();
      unsubSettings();
    };
  }, [subscribeWithIndexFallback]);

  const loadMoreProducts = useCallback(async () => {
    if (loadingMoreProducts || !hasMoreProducts || !lastProductDocRef.current || productsUsingFallbackRef.current) {
      return;
    }
    setLoadingMoreProducts(true);
    try {
      const nextQ = query(
        collection(db, 'products'),
        where('status', '==', 'active'),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        startAfter(lastProductDocRef.current),
        limit(PRODUCTS_PAGE_SIZE),
      );
      const snap = await getDocs(nextQ);
      const nextRows = snap.docs.map((d) => ({ ...(d.data() as Product), id: d.id }));
      setExtraProducts((prev) => {
        const map = new Map<string, Product>();
        for (const p of prev) map.set(p.id, p);
        for (const p of nextRows) map.set(p.id, p);
        return Array.from(map.values());
      });
      lastProductDocRef.current = snap.docs[snap.docs.length - 1] ?? lastProductDocRef.current;
      setHasMoreProducts(snap.docs.length === PRODUCTS_PAGE_SIZE);
    } catch (err) {
      if ((err as { code?: string }).code === 'failed-precondition') {
        setHasMoreProducts(false);
      } else {
        console.warn('Pagination produits:', err);
      }
    } finally {
      setLoadingMoreProducts(false);
    }
  }, [loadingMoreProducts, hasMoreProducts]);

  // Dedicated 1-doc listener for authenticated merchant's own shop (0 reads for non-merchants)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !firebaseUser?.emailVerified) {
      setMyOwnShop(null);
      return;
    }
    const ownShopQ = query(collection(db, 'shops'), where('ownerId', '==', uid), limit(1));
    const unsubOwnShop = onSnapshot(
      ownShopQ,
      (snap) => {
        if (snap.empty) {
          setMyOwnShop(null);
          return;
        }
        const preferred =
          snap.docs.find((d) => !DEMO_SHOP_IDS.has(d.id)) || snap.docs[0];
        setMyOwnShop({ ...(preferred.data() as Shop), id: preferred.id });
      },
      (err) => {
        console.warn('Lecture boutique personnelle:', err.message);
      },
    );
    return unsubOwnShop;
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified]);

  const isAccountActive =
    userProfile?.accountStatus !== 'deactivated' && userProfile?.accountStatus !== 'deleted';
  // Unification des comptes : tout utilisateur actif vérifié peut à la fois acheter ET vendre.
  const isMerchantOrAdmin = Boolean(
    isAdminFlag ||
      (firebaseUser && firebaseUser.emailVerified && isAccountActive),
  );
  const canBuy = !firebaseUser || isAccountActive;

  // Par défaut, si l'utilisateur n'a pas encore choisi une autre ville manuellement,
  // aligner le marché local sur sa ville/commune de profil.
  useEffect(() => {
    if (!userProfile?.city) return;
    try {
      const explicit = localStorage.getItem('chopconnect_market_city_explicit');
      if (!explicit) {
        setSelectedMarketCityState(userProfile.city);
      }
    } catch {
      // ignore
    }
  }, [userProfile?.city]);

  // Sync authenticated user's own products (unified accounts can publish & manage their own catalog)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !firebaseUser?.emailVerified) {
      setMyOwnProducts([]);
      return;
    }
    const ownIndexedQ = query(
      collection(db, 'products'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(20),
    );
    const ownFallbackQ = query(
      collection(db, 'products'),
      where('ownerId', '==', uid),
      limit(20),
    );
    return subscribeWithIndexFallback(
      ownIndexedQ,
      ownFallbackQ,
      (snap) => {
        setMyOwnProducts(snap.docs.map((d) => ({ ...(d.data() as Product), id: d.id })));
      },
      (err) => {
        console.warn('Lecture catalogue personnel:', err instanceof Error ? err.message : err);
      },
    );
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, isMerchantOrAdmin, subscribeWithIndexFallback]);

  const firestoreProducts = useMemo(() => {
    if (extraProducts.length === 0 && myOwnProducts.length === 0) return publicProducts;
    const map = new Map<string, Product>();
    for (const p of publicProducts) map.set(p.id, p);
    for (const p of extraProducts) map.set(p.id, p);
    for (const p of myOwnProducts) map.set(p.id, p);
    return Array.from(map.values());
  }, [publicProducts, extraProducts, myOwnProducts]);

  // Real Firestore catalog only (exclude mockup/demo accounts and products)
  const shops = useMemo(() => {
    const base = myOwnShop
      ? [myOwnShop, ...firestoreShops.filter((s) => s.id !== myOwnShop.id)]
      : firestoreShops;
    return base.filter((s) => !isDemoShop(s));
  }, [firestoreShops, myOwnShop]);

  const products = useMemo(() => {
    return firestoreProducts
      .filter((p) => !isDemoProduct(p))
      .sort((a, b) => getTimestampMs(b.createdAt || b.updatedAt) - getTimestampMs(a.createdAt || a.updatedAt));
  }, [firestoreProducts]);

  const firestoreProductIds = useMemo(
    () => new Set(firestoreProducts.map((p) => p.id)),
    [firestoreProducts],
  );

  const myShop = useMemo(() => {
    if (!firebaseUser) return null;
    if (myOwnShop) return myOwnShop;
    return (
      firestoreShops.find((s) => s.ownerId === firebaseUser.uid && !DEMO_SHOP_IDS.has(s.id)) ||
      firestoreShops.find((s) => s.ownerId === firebaseUser.uid) ||
      null
    );
  }, [myOwnShop, firestoreShops, firebaseUser]);

  // Synchroniser automatiquement la vraie photo et les coordonnées du compte sur la boutique personnelle
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !myShop || DEMO_SHOP_IDS.has(myShop.id)) return;
    const accountPhoto = userProfile?.photoUrl || firebaseUser.photoURL || '';
    const patch: Record<string, unknown> = {};
    if (
      accountPhoto &&
      (!myShop.logoUrl || myShop.logoUrl.startsWith('/src/assets/') || myShop.logoUrl === DEFAULT_SHOP_PLACEHOLDER)
    ) {
      patch.logoUrl = clampStr(accountPhoto, 300);
    }
    if (!myShop.phone && userProfile?.phone) {
      patch.phone = clampStr(userProfile.phone, 30);
    }
    if (!myShop.email && (userProfile?.email || firebaseUser.email)) {
      patch.email = clampStr(userProfile?.email || firebaseUser.email || '', 120);
    }
    if (!myShop.city && userProfile?.city) {
      patch.city = clampStr(userProfile.city, 80);
    }
    if (Object.keys(patch).length === 0) return;
    updateDoc(doc(db, 'shops', myShop.id), {
      ...patch,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }, [firebaseUser, userProfile, myShop]);

  const isCourier = Boolean(firebaseUser?.uid && firebaseUser?.emailVerified);

  // Authenticated User-Scoped Listeners (Orders, Conversations, Notifications)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !firebaseUser?.emailVerified) return;

    const buyerIndexedQ = query(
      collection(db, 'orders'),
      where('buyerId', '==', uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(ORDERS_PAGE_SIZE),
    );
    const buyerFallbackQ = query(
      collection(db, 'orders'),
      where('buyerId', '==', uid),
      limit(ORDERS_PAGE_SIZE),
    );

    let buyerList: Order[] = [];
    let sellerList: Order[] = [];
    let courierList: Order[] = [];
    let buyerMore = false;
    let sellerMore = false;
    let courierMore = false;

    const syncOrdersMerged = () => {
      const map = new Map<string, Order>();
      [...buyerList, ...sellerList, ...courierList].forEach((o) => map.set(o.id, o));
      const sorted = Array.from(map.values()).sort(
        (a, b) => getTimestampMs(b.createdAt || b.updatedAt) - getTimestampMs(a.createdAt || a.updatedAt),
      );
      setBaseOrders(sorted);
      setHasMoreOrders(buyerMore || sellerMore || courierMore);
    };

    const unsubBuyer = subscribeWithIndexFallback(
      buyerIndexedQ,
      buyerFallbackQ,
      (snap, usedFallback) => {
        buyerOrdersFallbackRef.current = usedFallback;
        buyerList = snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id }));
        lastBuyerOrderDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        buyerMore = !usedFallback && snap.docs.length === ORDERS_PAGE_SIZE;
        syncOrdersMerged();
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'orders');
      },
    );

    let unsubSeller: (() => void) | null = null;
    if (isMerchantOrAdmin) {
      const sellerIndexedQ = query(
        collection(db, 'orders'),
        where('shopOwnerId', '==', uid),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(ORDERS_PAGE_SIZE),
      );
      const sellerFallbackQ = query(
        collection(db, 'orders'),
        where('shopOwnerId', '==', uid),
        limit(ORDERS_PAGE_SIZE),
      );
      unsubSeller = subscribeWithIndexFallback(
        sellerIndexedQ,
        sellerFallbackQ,
        (snap, usedFallback) => {
          sellerOrdersFallbackRef.current = usedFallback;
          sellerList = snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id }));
          lastSellerOrderDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
          sellerMore = !usedFallback && snap.docs.length === ORDERS_PAGE_SIZE;
          syncOrdersMerged();
        },
        (err) => {
          logFirestoreError(err, OperationType.LIST, 'orders');
        },
      );
    }

    let unsubCourier: (() => void) | null = null;
    if (isCourier) {
      const courierIndexedQ = query(
        collection(db, 'orders'),
        where('courierId', '==', uid),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(ORDERS_PAGE_SIZE),
      );
      const courierFallbackQ = query(
        collection(db, 'orders'),
        where('courierId', '==', uid),
        limit(ORDERS_PAGE_SIZE),
      );
      unsubCourier = subscribeWithIndexFallback(
        courierIndexedQ,
        courierFallbackQ,
        (snap, usedFallback) => {
          courierOrdersFallbackRef.current = usedFallback;
          courierList = snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id }));
          lastCourierOrderDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
          courierMore = !usedFallback && snap.docs.length === ORDERS_PAGE_SIZE;
          syncOrdersMerged();
        },
        (err) => {
          logFirestoreError(err, OperationType.LIST, 'orders');
        },
      );
    } else {
      lastCourierOrderDocRef.current = null;
      courierOrdersFallbackRef.current = false;
    }

    const convIndexedQ = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(CONVERSATIONS_PAGE_SIZE),
    );
    const convFallbackQ = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      limit(CONVERSATIONS_PAGE_SIZE),
    );
    const unsubConv = subscribeWithIndexFallback(
      convIndexedQ,
      convFallbackQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as Conversation), id: d.id }))
          .filter((c) => !Array.isArray(c.hiddenFor) || !c.hiddenFor.includes(uid));
        list.sort((a, b) => getTimestampMs(b.updatedAt || b.createdAt) - getTimestampMs(a.updatedAt || a.createdAt));
        setConversations(list);

        if (hydratedConvVersionsRef.current === null) {
          const initialMap = new Map<string, string>();
          for (const c of list) {
            initialMap.set(c.id, `${getTimestampMs(c.updatedAt || c.createdAt)}_${c.lastMessage || ''}`);
          }
          hydratedConvVersionsRef.current = initialMap;
        } else {
          const prevMap = hydratedConvVersionsRef.current;
          for (const c of list) {
            const sig = `${getTimestampMs(c.updatedAt || c.createdAt)}_${c.lastMessage || ''}`;
            const prevSig = prevMap.get(c.id);
            prevMap.set(c.id, sig);
            if (
              prevSig !== sig &&
              c.lastSenderId &&
              c.lastSenderId !== uid &&
              Array.isArray(c.unreadFor) &&
              c.unreadFor.includes(uid) &&
              notificationPrefsRef.current.messages
            ) {
              const senderName =
                c.participantNames?.[c.lastSenderId] || c.shopName || 'Nouveau message';
              const bodyText = c.lastMessage || 'Vous avez reçu un nouveau message.';
              if (activeTabRef.current !== 'messages') {
                notifyToastRef.current(`Message de ${senderName}`, 'info');
              }
              if (typeof document === 'undefined' || document.hidden || activeTabRef.current !== 'messages') {
                showBrowserNotification({
                  title: senderName,
                  body: bodyText,
                  tag: `msg_${c.id}_${getTimestampMs(c.updatedAt || c.createdAt)}`,
                  onClick: () => setActiveTab('messages'),
                });
              }
            }
          }
        }
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'conversations');
      },
    );

    const notifIndexedQ = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(NOTIFICATIONS_PAGE_SIZE),
    );
    const notifFallbackQ = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      limit(NOTIFICATIONS_PAGE_SIZE),
    );
    const unsubNotif = subscribeWithIndexFallback(
      notifIndexedQ,
      notifFallbackQ,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as NotificationItem), id: d.id }));
        list.sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
        setNotifications(list);

        if (hydratedNotifIdsRef.current === null) {
          hydratedNotifIdsRef.current = new Set(list.map((n) => n.id));
        } else {
          const seenIds = hydratedNotifIdsRef.current;
          for (const n of list) {
            if (seenIds.has(n.id)) continue;
            seenIds.add(n.id);
            if (n.read) continue;
            // Self-authored system notifications (followed shop products) were already alerted when created
            if (n.senderId === uid && n.type === 'system') continue;
            const prefs = notificationPrefsRef.current;
            const allowed =
              n.type === 'order' || n.type === 'payment'
                ? prefs.orders
                : n.type === 'message' || n.type === 'call'
                  ? prefs.messages
                  : prefs.followedProducts;
            if (!allowed) continue;
            notifyToastRef.current(n.title, 'info');
            showBrowserNotification({
              title: n.title,
              body: n.body,
              tag: n.id,
              onClick: () => setActiveTab(n.linkTab || 'profil'),
            });
          }
        }
      },
      (err) => {
        console.warn('Lecture notifications:', err instanceof Error ? err.message : err);
      },
    );

    return () => {
      unsubBuyer();
      unsubSeller?.();
      unsubCourier?.();
      unsubConv();
      unsubNotif();
    };
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, isMerchantOrAdmin, isCourier, subscribeWithIndexFallback]);

  const orders = useMemo(() => {
    if (extraOrders.length === 0) return baseOrders;
    const map = new Map<string, Order>();
    for (const o of baseOrders) map.set(o.id, o);
    for (const o of extraOrders) {
      if (!map.has(o.id)) map.set(o.id, o);
    }
    return Array.from(map.values()).sort(
      (a, b) => getTimestampMs(b.createdAt || b.updatedAt) - getTimestampMs(a.createdAt || a.updatedAt),
    );
  }, [baseOrders, extraOrders]);

  const loadMoreOrders = useCallback(async () => {
    const uid = firebaseUser?.uid;
    if (!uid || !firebaseUser?.emailVerified || loadingMoreOrders || !hasMoreOrders) return;
    setLoadingMoreOrders(true);
    try {
      const fetched: Order[] = [];
      let moreBuyer = false;
      let moreSeller = false;
      let moreCourier = false;

      if (!buyerOrdersFallbackRef.current && lastBuyerOrderDocRef.current) {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('buyerId', '==', uid),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(lastBuyerOrderDocRef.current),
            limit(ORDERS_PAGE_SIZE),
          ),
        );
        fetched.push(...snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id })));
        if (snap.docs.length > 0) {
          lastBuyerOrderDocRef.current = snap.docs[snap.docs.length - 1];
        }
        moreBuyer = snap.docs.length === ORDERS_PAGE_SIZE;
      }

      if (isMerchantOrAdmin && !sellerOrdersFallbackRef.current && lastSellerOrderDocRef.current) {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('shopOwnerId', '==', uid),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(lastSellerOrderDocRef.current),
            limit(ORDERS_PAGE_SIZE),
          ),
        );
        fetched.push(...snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id })));
        if (snap.docs.length > 0) {
          lastSellerOrderDocRef.current = snap.docs[snap.docs.length - 1];
        }
        moreSeller = snap.docs.length === ORDERS_PAGE_SIZE;
      }

      if (isCourier && !courierOrdersFallbackRef.current && lastCourierOrderDocRef.current) {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('courierId', '==', uid),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(lastCourierOrderDocRef.current),
            limit(ORDERS_PAGE_SIZE),
          ),
        );
        fetched.push(...snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id })));
        if (snap.docs.length > 0) {
          lastCourierOrderDocRef.current = snap.docs[snap.docs.length - 1];
        }
        moreCourier = snap.docs.length === ORDERS_PAGE_SIZE;
      }

      if (fetched.length > 0) {
        setExtraOrders((prev) => {
          const map = new Map<string, Order>();
          for (const o of prev) map.set(o.id, o);
          for (const o of fetched) map.set(o.id, o);
          return Array.from(map.values());
        });
      }
      setHasMoreOrders(moreBuyer || moreSeller || moreCourier);
    } catch (err) {
      if ((err as { code?: string }).code === 'failed-precondition') {
        setHasMoreOrders(false);
      } else {
        console.warn('Pagination commandes:', err);
      }
    } finally {
      setLoadingMoreOrders(false);
    }
  }, [firebaseUser, loadingMoreOrders, hasMoreOrders, isMerchantOrAdmin, isCourier]);

  // Initialiser le cache local des abonnements & mentions J'aime (sans requêtes N+1)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) {
      setFollowedShopIds(new Set());
      setLikedProductIds(new Set());
      return;
    }
    try {
      const savedFollows = localStorage.getItem(`shopconnect_follows_${uid}`);
      setFollowedShopIds(savedFollows ? new Set(JSON.parse(savedFollows) as string[]) : new Set());
    } catch {
      setFollowedShopIds(new Set());
    }
    try {
      const savedLikes = localStorage.getItem(`shopconnect_likes_${uid}`);
      setLikedProductIds(savedLikes ? new Set(JSON.parse(savedLikes) as string[]) : new Set());
    } catch {
      setLikedProductIds(new Set());
    }
  }, [firebaseUser?.uid]);

  const signInWithGoogle = useCallback(
    async (preferredRole?: UserRole) => {
      if (preferredRole) {
        try {
          localStorage.setItem('shopconnect_pending_role', preferredRole);
        } catch {
          // ignore
        }
      }
      await signInWithPopup(auth, googleProvider);
      setIsAuthModalOpen(false);
      notifyToast('Connexion réussie sur SHOP CONNECT', 'success');
    },
    [notifyToast],
  );

  const registerWithEmail = useCallback(
    async (params: {
      displayName: string;
      email: string;
      phone: string;
      password: string;
      role: UserRole;
      country?: string;
      region?: string;
      department?: string;
      commune?: string;
      quartier?: string;
      city?: string;
      lat?: number;
      lng?: number;
    }) => {
      try {
        localStorage.setItem('shopconnect_pending_role', params.role);
        localStorage.setItem('shopconnect_pending_phone', clampStr(params.phone, 30));
        localStorage.setItem('shopconnect_pending_name', clampStr(params.displayName, 80));
        if (params.country) localStorage.setItem('shopconnect_pending_country', clampStr(params.country, 80));
        if (params.region) localStorage.setItem('shopconnect_pending_region', clampStr(params.region, 80));
        if (params.department) localStorage.setItem('shopconnect_pending_department', clampStr(params.department, 80));
        if (params.commune) localStorage.setItem('shopconnect_pending_commune', clampStr(params.commune, 80));
        if (params.quartier) localStorage.setItem('shopconnect_pending_quartier', clampStr(params.quartier, 80));
        if (params.city) {
          localStorage.setItem('shopconnect_pending_city', clampStr(params.city, 80));
          setSelectedMarketCityState(clampStr(params.city, 80));
        }
        if (typeof params.lat === 'number' && Number.isFinite(params.lat) && typeof params.lng === 'number' && Number.isFinite(params.lng)) {
          localStorage.setItem('shopconnect_pending_lat', String(Number(params.lat.toFixed(6))));
          localStorage.setItem('shopconnect_pending_lng', String(Number(params.lng.toFixed(6))));
        }
      } catch {
        // ignore
      }
      const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
      await updateProfile(cred.user, { displayName: clampStr(params.displayName, 80) });
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Ignored when verification email is deferred or throttled
      }
      notifyToast(
        'Compte créé ! Vérifiez le lien de confirmation envoyé dans votre boîte e-mail.',
        'info',
      );
    },
    [notifyToast],
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user.emailVerified) {
        setIsAuthModalOpen(false);
        notifyToast('Bienvenue sur SHOP CONNECT', 'success');
      } else {
        notifyToast('Compte connecté : vérifiez votre adresse e-mail pour activer toutes les actions.', 'info');
      }
      return { emailVerified: cred.user.emailVerified };
    },
    [notifyToast],
  );

  const resetPassword = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email.trim());
      notifyToast('E-mail de récupération envoyé', 'success');
    },
    [notifyToast],
  );

  const resendEmailVerification = useCallback(async () => {
    if (!firebaseUser) return;
    await sendEmailVerification(firebaseUser);
    notifyToast('Lien de vérification Firebase envoyé', 'success');
  }, [firebaseUser, notifyToast]);

  const reloadUserVerification = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    const refreshed = auth.currentUser;
    if (refreshed?.emailVerified) {
      await refreshed.getIdToken(true);
      await syncAuthenticatedUser(refreshed);
      notifyToast('Adresse e-mail vérifiée ! Votre compte est actif.', 'success');
      return true;
    }
    notifyToast('Votre e-mail n’est pas encore vérifié. Vérifiez votre boîte de réception.', 'info');
    return false;
  }, [syncAuthenticatedUser, notifyToast]);

  const logout = useCallback(async () => {
    try {
      await signOut(auth);
      setActiveConversationId(null);
      notifyToast('Vous êtes déconnecté', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de vous déconnecter.'), 'error');
    }
  }, [notifyToast]);

  const deactivateAccount = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      notifyToast('Veuillez vous connecter et vérifier votre e-mail.', 'error');
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', firebaseUser.uid), {
        accountStatus: 'deactivated',
        deactivatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (myOwnShop && !DEMO_SHOP_IDS.has(myOwnShop.id)) {
        batch.update(doc(db, 'shops', myOwnShop.id), {
          isActive: false,
          isOpen: false,
          updatedAt: serverTimestamp(),
        });
      }
      for (const p of myOwnProducts) {
        if (p.ownerId === firebaseUser.uid && p.status === 'active') {
          batch.update(doc(db, 'products', p.id), {
            status: 'archived',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setUserProfile((prev) => (prev ? { ...prev, accountStatus: 'deactivated' } : prev));
      setCartItems([]);
      notifyToast('Compte désactivé temporairement. Votre boutique et vos produits sont masqués jusqu’à réactivation.', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de désactiver votre compte.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  }, [firebaseUser, myOwnShop, myOwnProducts, notifyToast]);

  const reactivateAccount = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', firebaseUser.uid), {
        accountStatus: 'active',
        deactivatedAt: null,
        updatedAt: serverTimestamp(),
      });
      if (myOwnShop && !DEMO_SHOP_IDS.has(myOwnShop.id)) {
        batch.update(doc(db, 'shops', myOwnShop.id), {
          isActive: true,
          isOpen: true,
          updatedAt: serverTimestamp(),
        });
      }
      for (const p of myOwnProducts) {
        if (p.ownerId === firebaseUser.uid && p.status === 'archived') {
          batch.update(doc(db, 'products', p.id), {
            status: p.stock > 0 ? 'active' : 'out_of_stock',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setUserProfile((prev) => (prev ? { ...prev, accountStatus: 'active', deactivatedAt: null } : prev));
      notifyToast('Votre compte, votre boutique et vos produits sont à nouveau visibles !', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de réactiver votre compte.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  }, [firebaseUser, myOwnShop, myOwnProducts, notifyToast]);

  const permanentlyDeleteAccount = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      notifyToast('Veuillez vous connecter et vérifier votre e-mail.', 'error');
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', firebaseUser.uid), {
        displayName: 'Compte supprimé',
        email: '',
        phone: '',
        photoUrl: '',
        city: '',
        region: '',
        department: '',
        commune: '',
        quartier: '',
        address: '',
        phoneHash: '',
        accountStatus: 'deleted',
        deactivatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (myOwnShop && !DEMO_SHOP_IDS.has(myOwnShop.id)) {
        batch.update(doc(db, 'shops', myOwnShop.id), {
          isActive: false,
          isOpen: false,
          updatedAt: serverTimestamp(),
        });
      }
      for (const p of myOwnProducts) {
        if (p.ownerId === firebaseUser.uid && p.status !== 'archived') {
          batch.update(doc(db, 'products', p.id), {
            status: 'archived',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      clearContactMatchData();
      setMatchedContactHashes(new Set());
      setCartItems([]);
      setIsCartOpen(false);
      setActiveConversationId(null);

      try {
        await deleteUser(firebaseUser);
        notifyToast('Votre compte a été définitivement supprimé.', 'info');
      } catch (authErr) {
        const code = (authErr as { code?: string })?.code;
        await signOut(auth);
        if (code === 'auth/requires-recent-login') {
          notifyToast(
            'Vos données et produits ont été supprimés/masqués. Reconnectez-vous brièvement si vous souhaitez supprimer aussi vos identifiants Firebase.',
            'info',
          );
        } else {
          notifyToast('Vos données publiques ont été supprimées et vous êtes déconnecté.', 'info');
        }
      }
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer définitivement le compte.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  }, [firebaseUser, myOwnShop, myOwnProducts, notifyToast]);

  const updateUserProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!firebaseUser) return;
      if (!firebaseUser.emailVerified) {
        notifyToast('Veuillez vérifier votre e-mail avant d’enregistrer votre profil.', 'info');
        return;
      }
      const ref = doc(db, 'users', firebaseUser.uid);
      const allowedPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const statePatch: Partial<UserProfile> = {};
      if (patch.displayName !== undefined) {
        const cleanName = clampStr(patch.displayName, 80);
        if (cleanName.length >= 1) {
          allowedPatch.displayName = cleanName;
          statePatch.displayName = cleanName;
        }
      }
      if (patch.phone !== undefined) {
        const cleanPhone = clampStr(patch.phone, 30);
        allowedPatch.phone = cleanPhone;
        statePatch.phone = cleanPhone;
        const phoneHash = cleanPhone ? await hashPhoneSha256(cleanPhone) : '';
        allowedPatch.phoneHash = phoneHash;
        statePatch.phoneHash = phoneHash;
      }
      if (
        isAdminFlag &&
        patch.role !== undefined &&
        (patch.role === 'client' || patch.role === 'merchant' || patch.role === 'courier' || patch.role === 'admin')
      ) {
        allowedPatch.role = patch.role;
        statePatch.role = patch.role;
      }
      if (patch.country !== undefined) {
        const cleanCountry = clampStr(patch.country, 80);
        allowedPatch.country = cleanCountry;
        statePatch.country = cleanCountry;
      }
      if (patch.city !== undefined) {
        const cleanCity = clampStr(patch.city, 80) || 'Dakar';
        allowedPatch.city = cleanCity;
        statePatch.city = cleanCity;
      }
      if (patch.region !== undefined) {
        const cleanRegion = clampStr(patch.region, 80);
        allowedPatch.region = cleanRegion;
        statePatch.region = cleanRegion;
      }
      if (patch.department !== undefined) {
        const cleanDept = clampStr(patch.department, 80);
        allowedPatch.department = cleanDept;
        statePatch.department = cleanDept;
      }
      if (patch.commune !== undefined) {
        const cleanCommune = clampStr(patch.commune, 80);
        allowedPatch.commune = cleanCommune;
        statePatch.commune = cleanCommune;
      }
      if (patch.quartier !== undefined) {
        const cleanQuartier = clampStr(patch.quartier, 80);
        allowedPatch.quartier = cleanQuartier;
        statePatch.quartier = cleanQuartier;
      }
      if (patch.address !== undefined) {
        const cleanAddress = clampStr(patch.address, 200);
        allowedPatch.address = cleanAddress;
        statePatch.address = cleanAddress;
      }
      if (
        typeof patch.lat === 'number' &&
        Number.isFinite(patch.lat) &&
        patch.lat >= -90 &&
        patch.lat <= 90 &&
        typeof patch.lng === 'number' &&
        Number.isFinite(patch.lng) &&
        patch.lng >= -180 &&
        patch.lng <= 180
      ) {
        const safeLat = Number(patch.lat.toFixed(6));
        const safeLng = Number(patch.lng.toFixed(6));
        allowedPatch.lat = safeLat;
        allowedPatch.lng = safeLng;
        statePatch.lat = safeLat;
        statePatch.lng = safeLng;
      }
      if (patch.photoUrl !== undefined) {
        const cleanPhoto = clampStr(patch.photoUrl, 300);
        allowedPatch.photoUrl = cleanPhoto;
        statePatch.photoUrl = cleanPhoto;
      }
      if (patch.themePreference !== undefined) {
        allowedPatch.themePreference = patch.themePreference;
        statePatch.themePreference = patch.themePreference;
      }
      if (patch.blockedUserIds !== undefined) {
        const safeBlocked = patch.blockedUserIds.slice(0, 50);
        allowedPatch.blockedUserIds = safeBlocked;
        statePatch.blockedUserIds = safeBlocked;
      }

      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, allowedPatch);
          setUserProfile((prev) => (prev ? { ...prev, ...statePatch } : prev));
        } else {
          let pendingPhone = '';
          let pendingName = '';
          try {
            pendingPhone = localStorage.getItem('shopconnect_pending_phone') || '';
            pendingName = localStorage.getItem('shopconnect_pending_name') || '';
          } catch {
            // ignore
          }
          const fallbackName =
            statePatch.displayName ||
            clampStr(userProfile?.displayName || firebaseUser.displayName || pendingName || firebaseUser.email?.split('@')[0] || 'Utilisateur', 80) ||
            'Utilisateur';
          const createdProfile: UserProfile = {
            uid: firebaseUser.uid,
            displayName: fallbackName,
            email: clampStr(firebaseUser.email || '', 120),
            phone: statePatch.phone ?? clampStr(userProfile?.phone || pendingPhone || '', 30),
            role: isAdminFlag ? (statePatch.role || 'admin') : 'client',
            photoUrl: statePatch.photoUrl ?? clampStr(firebaseUser.photoURL || '', 300),
            ...(statePatch.country ? { country: statePatch.country } : {}),
            city: statePatch.city || 'Dakar',
            ...(statePatch.region ? { region: statePatch.region } : {}),
            ...(statePatch.department ? { department: statePatch.department } : {}),
            ...(statePatch.commune ? { commune: statePatch.commune } : {}),
            ...(statePatch.quartier ? { quartier: statePatch.quartier } : {}),
            address: statePatch.address || '',
            ...(typeof statePatch.lat === 'number' && typeof statePatch.lng === 'number'
              ? { lat: statePatch.lat, lng: statePatch.lng }
              : {}),
            themePreference: statePatch.themePreference || theme,
            blockedUserIds: statePatch.blockedUserIds || [],
          };
          await setDoc(ref, {
            ...createdProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setUserProfile(createdProfile);
        }
        notifyToast('Profil mis à jour', 'success');
      } catch (err) {
        notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour le profil.'), 'error');
        logFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      }
    },
    [firebaseUser, userProfile, isAdminFlag, theme, notifyToast],
  );

  const readCachedCloudFiles = useCallback((uid?: string | null): StoredMediaFile[] => {
    if (!uid) return [];
    try {
      const raw = localStorage.getItem(`shopconnect_cloud_files_${uid}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as StoredMediaFile[]) : [];
    } catch {
      return [];
    }
  }, []);

  const saveCloudFileRecord = useCallback(
    (uid: string | undefined, entry: StoredMediaFile) => {
      if (!uid) return;
      const existing = readCachedCloudFiles(uid).filter((item) => item.url !== entry.url);
      const next = [entry, ...existing].slice(0, 60);
      try {
        localStorage.setItem(`shopconnect_cloud_files_${uid}`, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      setStoredFiles((prev) => {
        const dedup = prev.filter((item) => item.url !== entry.url);
        return [entry, ...dedup].slice(0, 60);
      });
    },
    [readCachedCloudFiles],
  );

  const refreshStoredFiles = useCallback(async () => {
    const cloudCached = readCachedCloudFiles(firebaseUser?.uid);
    let serverFiles: StoredMediaFile[] = [];
    if (hasApiBackend()) {
      try {
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        const resp = await fetch(getApiUrl('/api/media/files'), {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (resp.ok) {
          const contentType = resp.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = (await resp.json()) as { files?: StoredMediaFile[] };
            if (Array.isArray(data.files)) {
              serverFiles = data.files.map((f) => ({ ...f, provider: f.provider || 'local' }));
            }
          }
        }
      } catch {
        // ignore transient fetch errors or static hosting
      }
    }
    const merged = new Map<string, StoredMediaFile>();
    for (const item of [...cloudCached, ...serverFiles]) {
      merged.set(item.url, item);
    }
    setStoredFiles(Array.from(merged.values()).slice(0, 60));
  }, [firebaseUser?.uid, readCachedCloudFiles]);

  useEffect(() => {
    if (firebaseUser?.uid) {
      void refreshStoredFiles();
    } else {
      setStoredFiles([]);
    }
  }, [firebaseUser?.uid, refreshStoredFiles]);

  const deleteStoredFile = useCallback(
    async (filename: string) => {
      const target = storedFiles.find((f) => f.name === filename);
      const isCloudOnly = Boolean(target && target.provider && target.provider !== 'local');
      if (!isCloudOnly && hasApiBackend()) {
        try {
          const token = await auth.currentUser?.getIdToken().catch(() => null);
          const resp = await fetch(getApiUrl(`/api/media/files/${encodeURIComponent(filename)}`), {
            method: 'DELETE',
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          });
          if (!resp.ok && resp.status !== 404) {
            const data = (await resp.json().catch(() => ({}))) as { error?: string };
            throw new Error(data.error || 'Échec de la suppression du fichier');
          }
        } catch (err) {
          if (!(err instanceof TypeError)) {
            throw err;
          }
        }
      }
      if (firebaseUser?.uid) {
        const nextCached = readCachedCloudFiles(firebaseUser.uid).filter((f) => f.name !== filename);
        try {
          localStorage.setItem(`shopconnect_cloud_files_${firebaseUser.uid}`, JSON.stringify(nextCached));
        } catch {
          // ignore
        }
      }
      setStoredFiles((prev) => prev.filter((f) => f.name !== filename));
      notifyToast(
        isCloudOnly ? 'Média retiré de la liste récente' : 'Fichier supprimé du stockage',
        'info',
      );
    },
    [firebaseUser?.uid, notifyToast, readCachedCloudFiles, storedFiles],
  );

  const uploadMediaFile = useCallback(
    async (file: File, onProgress?: (percent: number) => void) => {
      const maxBytes = 16 * 1024 * 1024;
      if (file.size > maxBytes) {
        throw new Error('Fichier trop volumineux : la taille maximale autorisée est de 15 Mo.');
      }

      const sendBackendXhr = (endpoint: string, formData: FormData, token: string | null) =>
        new Promise<{ status: number; ok: boolean; contentType: string; responseText: string }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', endpoint, true);
          if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          if (xhr.upload && onProgress) {
            xhr.upload.onprogress = (ev) => {
              if (ev.lengthComputable && ev.total > 0) {
                const pct = Math.min(98, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
                onProgress(pct);
              }
            };
          }
          xhr.onload = () => {
            resolve({
              status: xhr.status,
              ok: xhr.status >= 200 && xhr.status < 300,
              contentType: xhr.getResponseHeader('content-type') || '',
              responseText: xhr.responseText || '',
            });
          };
          xhr.onerror = () => reject(new TypeError('NETWORK_ERROR'));
          xhr.send(formData);
        });

      const isGithubPages =
        typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io');
      const tryBackend = hasApiBackend() || !isGithubPages;

      if (tryBackend) {
        const primaryEndpoint = getApiUrl('/api/media/upload');
        const baseEndpoints =
          primaryEndpoint !== '/api/media/upload' && !isGithubPages
            ? [primaryEndpoint, '/api/media/upload']
            : [primaryEndpoint];
        const endpoints = !isGithubPages ? [...baseEndpoints, '/api/media/upload'] : baseEndpoints;
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        let sawNetworkFailure = false;

        for (let idx = 0; idx < endpoints.length; idx += 1) {
          const endpoint = endpoints[idx];
          try {
            onProgress?.(2);
            const formData = new FormData();
            formData.append('file', file);
            const resp = await sendBackendXhr(endpoint, formData, token ?? null);
            const contentType = resp.contentType;
            if (
              resp.status === 404 ||
              resp.status === 405 ||
              resp.status >= 502 ||
              (resp.ok && !contentType.includes('application/json'))
            ) {
              if (resp.status >= 502) sawNetworkFailure = true;
              continue;
            }
            const rawText = resp.responseText;
            let data: {
              url?: string;
              mediaType?: 'image' | 'video' | 'voice';
              name?: string;
              size?: number;
              provider?: 'supabase' | 'imgbb' | 'local';
              error?: string;
            } = {};
            try {
              data = JSON.parse(rawText) as typeof data;
            } catch {
              if (resp.status === 413) {
                throw new Error('Vidéo trop volumineuse (limite autorisée : 15 Mo).');
              }
            }
            if (!resp.ok || !data.url || !data.mediaType) {
              throw new Error(data.error || 'Échec du téléversement média');
            }
            onProgress?.(100);
            if (data.provider && data.provider !== 'local') {
              saveCloudFileRecord(firebaseUser?.uid, {
                name: data.name || `${Date.now()}_${file.name}`,
                url: data.url,
                mediaType: data.mediaType,
                size: data.size ?? file.size,
                createdAt: new Date().toISOString(),
                provider: data.provider,
              });
            } else {
              void refreshStoredFiles();
            }
            return { url: data.url, mediaType: data.mediaType };
          } catch (err) {
            if (err instanceof TypeError) {
              sawNetworkFailure = true;
              if (idx < endpoints.length - 1) {
                await new Promise((r) => setTimeout(r, 450));
              }
              continue;
            }
            throw err;
          }
        }

        if (sawNetworkFailure && !isGithubPages) {
          try {
            const cloudResult = await uploadToFreeCloudStorage(file, firebaseUser?.uid, onProgress);
            saveCloudFileRecord(firebaseUser?.uid, {
              name: cloudResult.name,
              url: cloudResult.url,
              mediaType: cloudResult.mediaType,
              size: cloudResult.size,
              createdAt: new Date().toISOString(),
              provider: cloudResult.provider,
            });
            return { url: cloudResult.url, mediaType: cloudResult.mediaType };
          } catch {
            throw new Error(
              'Serveur média momentanément inaccessible. Vérifiez votre connexion Internet et réessayez.',
            );
          }
        }
      }

      const cloudResult = await uploadToFreeCloudStorage(file, firebaseUser?.uid, onProgress);
      saveCloudFileRecord(firebaseUser?.uid, {
        name: cloudResult.name,
        url: cloudResult.url,
        mediaType: cloudResult.mediaType,
        size: cloudResult.size,
        createdAt: new Date().toISOString(),
        provider: cloudResult.provider,
      });
      return { url: cloudResult.url, mediaType: cloudResult.mediaType };
    },
    [firebaseUser?.uid, refreshStoredFiles, saveCloudFileRecord],
  );

  const addToCart = useCallback(
    (product: Product, qty = 1) => {
      if (firebaseUser && !isAccountActive) {
        notifyToast('Votre compte est désactivé. Réactivez-le dans Profil → Paramètres pour acheter.', 'error');
        return;
      }
      if (firebaseUser && product.ownerId === firebaseUser.uid) {
        notifyToast('Vous ne pouvez pas acheter vos propres produits.', 'info');
        return;
      }
      const targetShop = shops.find((s) => s.id === product.shopId);
      if (targetShop && targetShop.isOpen === false) {
        notifyToast(
          `Boutique fermée : ${targetShop.name} ne prend actuellement pas de commandes.`,
          'error',
        );
        return;
      }
      if (product.stock <= 0) {
        notifyToast('Produit en rupture de stock', 'error');
        return;
      }
      const maxAllowed = Math.min(product.stock, 50);
      setCartItems((prev) => {
        const existing = prev.find((item) => item.product.id === product.id);
        if (existing) {
          const nextQty = Math.min(maxAllowed, existing.quantity + qty);
          return prev.map((item) =>
            item.product.id === product.id ? { ...item, product, quantity: nextQty } : item,
          );
        }
        return [...prev, { product, quantity: Math.min(maxAllowed, Math.max(1, qty)) }];
      });
      notifyToast(`${product.title} ajouté au panier`, 'success');
    },
    [firebaseUser, isAccountActive, shops, notifyToast],
  );

  const updateCartQty = useCallback((productId: string, qty: number) => {
    setCartItems((prev) => {
      if (qty <= 0) return prev.filter((item) => item.product.id !== productId);
      return prev.map((item) => {
        if (item.product.id !== productId) return item;
        const maxAllowed = Math.min(item.product.stock, 50);
        return { ...item, quantity: Math.min(maxAllowed, qty) };
      });
    });
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setCartItems((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const toggleLikeProduct = useCallback(
    async (product: Product) => {
      if (!firebaseUser) {
        setIsAuthModalOpen(true);
        return;
      }
      if (!firebaseUser.emailVerified) {
        notifyToast('Veuillez vérifier votre e-mail avant d’aimer un produit.', 'info');
        return;
      }
      if (pendingLikesRef.current.has(product.id)) return;
      pendingLikesRef.current.add(product.id);

      const alreadyLiked = likedProductIds.has(product.id);
      const saveLocalLikes = (setVal: Set<string>) => {
        try {
          localStorage.setItem(`shopconnect_likes_${firebaseUser.uid}`, JSON.stringify(Array.from(setVal)));
        } catch {
          // ignore
        }
      };

      const nextSet = new Set(likedProductIds);
      if (alreadyLiked) nextSet.delete(product.id);
      else nextSet.add(product.id);
      setLikedProductIds(nextSet);
      saveLocalLikes(nextSet);

      const isPersistedInDb = firestoreProducts.some((p) => p.id === product.id);
      if (!isPersistedInDb) {
        pendingLikesRef.current.delete(product.id);
        return;
      }

      const likeRef = doc(db, 'products', product.id, 'likes', firebaseUser.uid);
      const prodRef = doc(db, 'products', product.id);
      const userRef = doc(db, 'users', firebaseUser.uid);
      try {
        const existingLikeSnap = await getDoc(likeRef);
        const batch = writeBatch(db);
        if (alreadyLiked && existingLikeSnap.exists()) {
          batch.delete(likeRef);
          if ((product.likesCount || 0) > 0) {
            batch.update(prodRef, {
              likesCount: increment(-1),
              updatedAt: serverTimestamp(),
            });
          }
          if (userProfile) {
            batch.update(userRef, {
              likedProductIds: arrayRemove(product.id),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } else if (!alreadyLiked && !existingLikeSnap.exists()) {
          batch.set(likeRef, {
            userId: firebaseUser.uid,
            productId: product.id,
            createdAt: serverTimestamp(),
          });
          batch.update(prodRef, {
            likesCount: increment(1),
            updatedAt: serverTimestamp(),
          });
          if (userProfile && likedProductIds.size < 200) {
            batch.update(userRef, {
              likedProductIds: arrayUnion(product.id),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
      } catch (err) {
        const rollback = new Set(nextSet);
        if (alreadyLiked) rollback.add(product.id);
        else rollback.delete(product.id);
        setLikedProductIds(rollback);
        saveLocalLikes(rollback);
        notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour le J’aime.'), 'error');
        logFirestoreError(err, OperationType.WRITE, `products/${product.id}/likes`);
      } finally {
        pendingLikesRef.current.delete(product.id);
      }
    },
    [firebaseUser, userProfile, likedProductIds, firestoreProducts, notifyToast],
  );

  const toggleFollowShop = useCallback(
    async (shop: Shop) => {
      if (!firebaseUser) {
        setIsAuthModalOpen(true);
        return;
      }
      if (!firebaseUser.emailVerified) {
        notifyToast('Veuillez vérifier votre e-mail avant de vous abonner à une boutique.', 'info');
        return;
      }
      if (pendingFollowsRef.current.has(shop.id)) return;
      pendingFollowsRef.current.add(shop.id);

      const alreadyFollowed = followedShopIds.has(shop.id);
      const saveLocalFollows = (setVal: Set<string>) => {
        try {
          localStorage.setItem(`shopconnect_follows_${firebaseUser.uid}`, JSON.stringify(Array.from(setVal)));
        } catch {
          // ignore
        }
      };

      const nextSet = new Set(followedShopIds);
      if (alreadyFollowed) nextSet.delete(shop.id);
      else nextSet.add(shop.id);
      setFollowedShopIds(nextSet);
      saveLocalFollows(nextSet);

      const isPersisted = firestoreShops.some((s) => s.id === shop.id) || myOwnShop?.id === shop.id;
      if (!isPersisted) {
        pendingFollowsRef.current.delete(shop.id);
        notifyToast(alreadyFollowed ? `Désabonné de ${shop.name}` : `Abonné à ${shop.name}`, 'success');
        return;
      }

      const folRef = doc(db, 'shops', shop.id, 'followers', firebaseUser.uid);
      const shopRef = doc(db, 'shops', shop.id);
      const userRef = doc(db, 'users', firebaseUser.uid);
      try {
        const existingFollowSnap = await getDoc(folRef);
        const batch = writeBatch(db);
        if (alreadyFollowed && existingFollowSnap.exists()) {
          batch.delete(folRef);
          if ((shop.followersCount || 0) > 0) {
            batch.update(shopRef, {
              followersCount: increment(-1),
              updatedAt: serverTimestamp(),
            });
          }
          if (userProfile) {
            batch.update(userRef, {
              followedShopIds: arrayRemove(shop.id),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } else if (!alreadyFollowed && !existingFollowSnap.exists()) {
          batch.set(folRef, {
            followerId: firebaseUser.uid,
            shopId: shop.id,
            createdAt: serverTimestamp(),
          });
          batch.update(shopRef, {
            followersCount: increment(1),
            updatedAt: serverTimestamp(),
          });
          if (userProfile && followedShopIds.size < 200) {
            batch.update(userRef, {
              followedShopIds: arrayUnion(shop.id),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        notifyToast(alreadyFollowed ? `Désabonné de ${shop.name}` : `Abonné à ${shop.name}`, 'success');
      } catch (err) {
        const rollback = new Set(nextSet);
        if (alreadyFollowed) rollback.add(shop.id);
        else rollback.delete(shop.id);
        setFollowedShopIds(rollback);
        saveLocalFollows(rollback);
        notifyToast(getFriendlyErrorMessage(err, 'Impossible de modifier votre abonnement.'), 'error');
        logFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/followers`);
      } finally {
        pendingFollowsRef.current.delete(shop.id);
      }
    },
    [firebaseUser, userProfile, followedShopIds, firestoreShops, myOwnShop, notifyToast],
  );

  const openChatWithMerchant = useCallback(
    async (shop: Shop, product?: Product) => {
      if (!firebaseUser) {
        setIsAuthModalOpen(true);
        return;
      }
      if (!firebaseUser.emailVerified) {
        notifyToast('Veuillez vérifier votre e-mail avant d’envoyer un message.', 'info');
        return;
      }
      if (shop.ownerId === firebaseUser.uid) {
        notifyToast(
          DEMO_SHOP_IDS.has(shop.id)
            ? 'Cette boutique de démonstration est rattachée à votre compte administrateur.'
            : 'Vous êtes le propriétaire de cette boutique.',
          'info',
        );
        return;
      }
      const otherUid = shop.ownerId;
      if (!otherUid) {
        notifyToast('Messagerie indisponible pour cette boutique.', 'info');
        return;
      }
      const sortedIds = [firebaseUser.uid, otherUid].sort();
      const convId = sanitizeId(`conv_${sortedIds[0]}_${sortedIds[1]}_${shop.id}`);
      const convRef = doc(db, 'conversations', convId);
      const safeShopName = clampStr(shop.name || product?.shopName || 'Boutique', 80) || 'Boutique';
      const safeSenderName = clampStr(userProfile?.displayName || firebaseUser.displayName || 'Client', 80) || 'Client';

      try {
        const snap = await getDoc(convRef);
        const batch = writeBatch(db);
        let hasWrites = false;
        const previewMessage = clampStr(
          product ? `Produit : ${product.title}` : 'Nouvelle conversation',
          300,
        );

        if (!snap.exists()) {
          batch.set(convRef, {
            id: convId,
            participantIds: sortedIds,
            participantNames: {
              [firebaseUser.uid]: safeSenderName,
              [otherUid]: safeShopName,
            },
            shopId: clampStr(shop.id, 128),
            shopName: safeShopName,
            lastMessage: previewMessage,
            lastSenderId: firebaseUser.uid,
            hiddenFor: [],
            unreadFor: product ? [otherUid] : [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          hasWrites = true;
        } else {
          const existingHidden = Array.isArray(snap.data()?.hiddenFor) ? (snap.data()?.hiddenFor as string[]) : [];
          if (!product && existingHidden.includes(firebaseUser.uid)) {
            batch.update(convRef, {
              hiddenFor: existingHidden.filter((id) => id !== firebaseUser.uid),
            });
            hasWrites = true;
          }
        }

        if (product) {
          const msgId = sanitizeId(`msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
          batch.set(doc(db, 'conversations', convId, 'messages', msgId), {
            id: msgId,
            senderId: firebaseUser.uid,
            senderName: safeSenderName,
            type: 'product_link',
            text: clampStr(`Bonjour ${safeShopName}, ce produit m'intéresse !`, 2000),
            productId: clampStr(product.id, 128),
            productTitle: clampStr(product.title || 'Produit', 120),
            productPrice: Math.max(0, Number(product.price) || 0),
            productImageUrl: clampStr(product.imageUrl || '', 300),
            createdAt: serverTimestamp(),
          });
          if (snap.exists()) {
            batch.update(convRef, {
              lastMessage: previewMessage,
              lastSenderId: firebaseUser.uid,
              hiddenFor: [],
              unreadFor: [otherUid],
              updatedAt: serverTimestamp(),
            });
          }
          hasWrites = true;
        }

        if (hasWrites) {
          await batch.commit();
        }

        setActiveConversationId(convId);
        setActiveTab('messages');
      } catch (err) {
        notifyToast(getFriendlyErrorMessage(err, 'Impossible d’ouvrir la conversation.'), 'error');
        logFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
      }
    },
    [firebaseUser, userProfile, notifyToast],
  );

  const updateLaunchSettings = useCallback(
    async (patch: { freeLaunchMode?: boolean; wavePaymentsEnabled?: boolean }) => {
      if (!firebaseUser || !isAdminFlag) {
        notifyToast('Action réservée à l’administrateur.', 'error');
        return;
      }
      const settingsRef = doc(db, 'platformSettings', 'global');
      const snap = await getDoc(settingsRef);
      const existing = snap.exists() ? snap.data() : {};
      const nextRate =
        typeof existing.commissionRate === 'number' &&
        existing.commissionRate >= 0 &&
        existing.commissionRate <= 0.3
          ? existing.commissionRate
          : commissionRate;
      const nextFree =
        typeof patch.freeLaunchMode === 'boolean'
          ? patch.freeLaunchMode
          : typeof existing.freeLaunchMode === 'boolean'
            ? existing.freeLaunchMode
            : DEFAULT_FREE_LAUNCH_MODE;
      const nextWave =
        typeof patch.wavePaymentsEnabled === 'boolean'
          ? patch.wavePaymentsEnabled
          : typeof existing.wavePaymentsEnabled === 'boolean'
            ? existing.wavePaymentsEnabled
            : DEFAULT_WAVE_PAYMENTS_ENABLED;

      await setDoc(
        settingsRef,
        {
          commissionRate: nextRate,
          freeLaunchMode: nextFree,
          wavePaymentsEnabled: nextWave,
          ...(typeof existing.subscriptionAmountXof === 'number'
            ? { subscriptionAmountXof: existing.subscriptionAmountXof }
            : {}),
          ...(typeof existing.seeded === 'boolean' ? { seeded: existing.seeded } : {}),
          updatedBy: firebaseUser.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setFreeLaunchMode(nextFree);
      setWavePaymentsEnabled(nextWave);
    },
    [firebaseUser, isAdminFlag, commissionRate, notifyToast],
  );

  const value: AppContextValue = {
    authReady,
    firebaseUser,
    userProfile,
    isAdmin: isAdminFlag,
    canPublish: isMerchantOrAdmin,
    canBuy,
    theme,
    toggleTheme,
    setThemeMode,
    userPreferences,
    updateUserPreferences,
    activeTab,
    setActiveTab,
    shops,
    products,
    hasMoreProducts,
    loadingMoreProducts,
    loadMoreProducts,
    firestoreProductIds,
    myShop,
    orders,
    hasMoreOrders,
    loadingMoreOrders,
    loadMoreOrders,
    conversations,
    notifications,
    likedProductIds,
    followedShopIds,
    cartItems,
    isCartOpen,
    setIsCartOpen,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    selectedShopView,
    setSelectedShopView,
    selectedMarketCity,
    setSelectedMarketCity,
    matchedContactHashes,
    refreshMatchedContactHashes,
    activeConversationId,
    setActiveConversationId,
    openChatWithMerchant,
    isAuthModalOpen,
    setIsAuthModalOpen,
    signInWithGoogle,
    registerWithEmail,
    loginWithEmail,
    resetPassword,
    resendEmailVerification,
    reloadUserVerification,
    logout,
    deactivateAccount,
    reactivateAccount,
    permanentlyDeleteAccount,
    updateUserProfile,
    uploadMediaFile,
    storedFiles,
    refreshStoredFiles,
    deleteStoredFile,
    toggleLikeProduct,
    toggleFollowShop,
    commissionRate,
    effectiveCommissionRate,
    freeLaunchMode,
    wavePaymentsEnabled,
    updateLaunchSettings,
    merchantSubscription,
    merchantSubscriptionLoading,
    merchantSubscriptionError,
    refreshMerchantSubscription,
    profileSubTabRequest,
    clearProfileSubTabRequest,
    openSubscriptionTab,
    openProfileSubTab,
    isSocketConnected,
    onlineUserIds,
    sendSignal,
    subscribeSignal,
    notificationPermission,
    notificationPrefs,
    requestNotificationPermission,
    updateNotificationPrefs,
    notifyToast,
    toasts,
    dismissToast,
    dismissAllToasts,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
