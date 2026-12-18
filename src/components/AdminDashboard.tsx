import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Store,
  Users,
  Package,
  CreditCard,
  Flag,
  CheckCircle2,
  Database,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import type { Order, ReportRecord, Shop, UserProfile } from '../types/shopconnect';
import {
  clampStr,
  DEFAULT_SHOP_PLACEHOLDER,
  formatRelativeDate,
  formatXOF,
  getFriendlyErrorMessage,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  REPORT_STATUS_LABELS,
  resolveMediaUrl,
  resolveShopAvatarUrl,
  sanitizeId,
} from '../utils/format';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  merchant: 'Commerçant',
  courier: 'Livreur',
  client: 'Client',
};

type AdminSection = 'overview' | 'shops' | 'users' | 'products' | 'orders' | 'reports';
type PaginatedCollection = Exclude<AdminSection, 'overview'>;

const ADMIN_PAGE_SIZE = 20;

interface AdminProductSummary {
  id: string;
  title: string;
  shopName: string;
  price: number;
  stock: number;
}

function isMissingIndexErr(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === 'failed-precondition';
}

export function AdminDashboard() {
  const {
    isAdmin,
    firebaseUser,
    commissionRate,
    seedDemoCatalogInFirestore,
    notifyToast,
  } = useApp();

  const [section, setSection] = useState<AdminSection>('overview');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allShops, setAllShops] = useState<Shop[]>([]);
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [allReports, setAllReports] = useState<ReportRecord[]>([]);
  const [allProducts, setAllProducts] = useState<AdminProductSummary[]>([]);
  const [counts, setCounts] = useState({
    shops: 0,
    users: 0,
    products: 0,
    orders: 0,
    payments: 0,
    reports: 0,
  });
  const cursorsRef = useRef<Record<PaginatedCollection, QueryDocumentSnapshot<DocumentData> | null>>({
    shops: null,
    users: null,
    products: null,
    orders: null,
    reports: null,
  });
  const [hasMore, setHasMore] = useState<Record<PaginatedCollection, boolean>>({
    shops: false,
    users: false,
    products: false,
    orders: false,
    reports: false,
  });
  const loadedSectionsRef = useRef<Set<PaginatedCollection>>(new Set());
  const indexSupportedRef = useRef<Record<PaginatedCollection, boolean>>({
    shops: true,
    users: true,
    products: true,
    orders: true,
    reports: true,
  });
  const [ratePercent, setRatePercent] = useState(String(Math.round(commissionRate * 100)));
  const [loading, setLoading] = useState(false);
  const [loadingMoreKey, setLoadingMoreKey] = useState<PaginatedCollection | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [failedLogos, setFailedLogos] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setRatePercent(String(Math.round(commissionRate * 100)));
  }, [commissionRate]);

  const loadCounts = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [sCnt, uCnt, pCnt, oCnt, payCnt, rCnt] = await Promise.all([
        getCountFromServer(collection(db, 'shops')),
        getCountFromServer(collection(db, 'users')),
        getCountFromServer(collection(db, 'products')),
        getCountFromServer(collection(db, 'orders')),
        getCountFromServer(collection(db, 'payments')),
        getCountFromServer(collection(db, 'reports')),
      ]);
      setCounts({
        shops: sCnt.data().count,
        users: uCnt.data().count,
        products: pCnt.data().count,
        orders: oCnt.data().count,
        payments: payCnt.data().count,
        reports: rCnt.data().count,
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'permission-denied') {
        logFirestoreError(err, OperationType.LIST, 'admin/counts');
      } else {
        console.error('Comptage console admin:', err);
      }
    }
  }, [isAdmin]);

  const fetchCollectionPage = useCallback(
    async (col: PaginatedCollection, append: boolean) => {
      if (!isAdmin) return;
      if (append) {
        setLoadingMoreKey(col);
      } else {
        setLoading(true);
      }
      try {
        const cursor = append ? cursorsRef.current[col] : null;
        if (append && !cursor) return;

        let snap;
        try {
          const orderedQ = cursor
            ? query(
                collection(db, col),
                orderBy('createdAt', 'desc'),
                orderBy(documentId(), 'desc'),
                startAfter(cursor),
                limit(ADMIN_PAGE_SIZE),
              )
            : query(
                collection(db, col),
                orderBy('createdAt', 'desc'),
                orderBy(documentId(), 'desc'),
                limit(ADMIN_PAGE_SIZE),
              );
          snap = await getDocs(orderedQ);
          indexSupportedRef.current[col] = true;
        } catch (err) {
          if (!isMissingIndexErr(err) || append) throw err;
          indexSupportedRef.current[col] = false;
          snap = await getDocs(query(collection(db, col), limit(ADMIN_PAGE_SIZE)));
        }

        const lastDoc = snap.docs[snap.docs.length - 1] ?? null;
        const canPaginate = indexSupportedRef.current[col] && snap.docs.length === ADMIN_PAGE_SIZE;
        cursorsRef.current[col] = lastDoc;
        setHasMore((prev) => ({ ...prev, [col]: canPaginate }));
        loadedSectionsRef.current.add(col);

        if (col === 'users') {
          const page = snap.docs.map((d) => d.data() as UserProfile);
          setAllUsers((prev) => (append ? [...prev, ...page] : page));
        } else if (col === 'shops') {
          const page = snap.docs.map((d) => ({ ...(d.data() as Shop), id: d.id }));
          setAllShops((prev) => (append ? [...prev, ...page] : page));
        } else if (col === 'orders') {
          const page = snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id }));
          setAllOrders((prev) => (append ? [...prev, ...page] : page));
        } else if (col === 'reports') {
          const page = snap.docs.map((d) => ({ ...(d.data() as ReportRecord), id: d.id }));
          setAllReports((prev) => (append ? [...prev, ...page] : page));
        } else if (col === 'products') {
          const page = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              title: String(data.title || ''),
              shopName: String(data.shopName || ''),
              price: Number(data.price || 0),
              stock: Number(data.stock || 0),
            };
          });
          setAllProducts((prev) => (append ? [...prev, ...page] : page));
        }
      } catch (err) {
        notifyToast('Impossible de charger toutes les données administrateur.', 'error');
        if ((err as { code?: string })?.code === 'permission-denied') {
          logFirestoreError(err, OperationType.LIST, col);
        } else {
          console.error(`Chargement admin (${col}):`, err);
        }
      } finally {
        if (append) {
          setLoadingMoreKey(null);
        } else {
          setLoading(false);
        }
      }
    },
    [isAdmin, notifyToast],
  );

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    loadedSectionsRef.current.clear();
    const activeCol: PaginatedCollection = section === 'overview' ? 'orders' : section;
    await Promise.all([loadCounts(), fetchCollectionPage(activeCol, false)]);
  }, [isAdmin, section, loadCounts, fetchCollectionPage]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadCounts();
  }, [isAdmin, loadCounts]);

  useEffect(() => {
    if (!isAdmin) return;
    const targetCol: PaginatedCollection = section === 'overview' ? 'orders' : section;
    if (!loadedSectionsRef.current.has(targetCol)) {
      void fetchCollectionPage(targetCol, false);
    }
  }, [isAdmin, section, fetchCollectionPage]);

  const gmv = useMemo(
    () => allOrders.filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded').reduce((s, o) => s + o.totalAmount, 0),
    [allOrders],
  );
  const totalCommissions = useMemo(
    () => allOrders.filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded').reduce((s, o) => s + (o.commissionAmount || 0), 0),
    [allOrders],
  );

  if (!isAdmin) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Accès réservé aux administrateurs SHOP CONNECT.
      </div>
    );
  }

  const handleToggleVerifyShop = async (shop: Shop) => {
    setBusyActionId(shop.id);
    try {
      await updateDoc(doc(db, 'shops', shop.id), {
        isVerified: !shop.isVerified,
        updatedAt: serverTimestamp(),
      });
      setAllShops((prev) => prev.map((s) => (s.id === shop.id ? { ...s, isVerified: !s.isVerified } : s)));
      notifyToast(shop.isVerified ? 'Vérification retirée' : 'Boutique vérifiée', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de modifier le statut de vérification.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}`);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleActiveShop = async (shop: Shop) => {
    setBusyActionId(shop.id);
    try {
      await updateDoc(doc(db, 'shops', shop.id), {
        isActive: !shop.isActive,
        updatedAt: serverTimestamp(),
      });
      setAllShops((prev) => prev.map((s) => (s.id === shop.id ? { ...s, isActive: !s.isActive } : s)));
      notifyToast(shop.isActive ? 'Boutique suspendue' : 'Boutique activée', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de modifier le statut de la boutique.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}`);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSaveCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(ratePercent);
    const num = Number.isFinite(parsed) ? Math.max(0, Math.min(30, parsed)) / 100 : commissionRate;
    setBusyActionId('commission');
    try {
      await setDoc(
        doc(db, 'platformSettings', 'global'),
        {
          commissionRate: num,
          updatedBy: firebaseUser?.uid || 'admin',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      notifyToast(`Taux de commission mis à jour (${Math.round(num * 100)}%)`, 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’enregistrer la commission.'), 'error');
      logFirestoreError(err, OperationType.WRITE, 'platformSettings/global');
    } finally {
      setBusyActionId(null);
    }
  };

  const resolveAdminPaymentDoc = async (order: Order): Promise<DocumentSnapshot | null> => {
    if (order.paymentId) {
      const snap = await getDoc(doc(db, 'payments', order.paymentId)).catch(() => null);
      if (snap?.exists()) return snap;
    }
    const deterministicSnap = await getDoc(doc(db, 'payments', sanitizeId(`pay_${order.id}`))).catch(() => null);
    if (deterministicSnap?.exists()) return deterministicSnap;
    const legacySnap = await getDocs(
      query(collection(db, 'payments'), where('orderId', '==', order.id), limit(1)),
    ).catch(() => null);
    return legacySnap && !legacySnap.empty ? legacySnap.docs[0] : null;
  };

  const handleAdminRefund = async (order: Order) => {
    setBusyActionId(order.id);
    try {
      const payDoc = await resolveAdminPaymentDoc(order);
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
        ...(firebaseUser?.uid ? { senderId: firebaseUser.uid } : {}),
        orderId: order.id,
        title: `Commande #${order.id.slice(-8)} remboursée`,
        body: clampStr(
          `Remboursement administrateur de ${formatXOF(order.totalAmount)} validé pour ${order.shopName}.`,
          300,
        ),
        type: 'order',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setAllOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, orderStatus: 'refunded', paymentStatus: 'refunded' } : o)),
      );
      notifyToast('Remboursement effectué', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’effectuer le remboursement.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleResolveReport = async (rep: ReportRecord, status: ReportRecord['status']) => {
    setBusyActionId(rep.id);
    try {
      await updateDoc(doc(db, 'reports', rep.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      setAllReports((prev) => prev.map((r) => (r.id === rep.id ? { ...r, status } : r)));
      notifyToast('Signalement mis à jour', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour le signalement.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `reports/${rep.id}`);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setBusyActionId(productId);
    try {
      await deleteDoc(doc(db, 'products', productId));
      setAllProducts((prev) => prev.filter((p) => p.id !== productId));
      setCounts((prev) => ({ ...prev, products: Math.max(0, prev.products - 1) }));
      notifyToast('Produit supprimé par modération', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer le produit.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `products/${productId}`);
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Console Administration SHOP CONNECT
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await seedDemoCatalogInFirestore();
              await loadAdminData();
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Database className="w-3.5 h-3.5 text-emerald-600" />
            Synchroniser catalogue initial
          </button>
          <button
            type="button"
            onClick={loadAdminData}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
          >
            {loading ? 'Chargement...' : 'Actualiser'}
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'overview', label: 'Statistiques & Commissions' },
          { id: 'shops', label: `Boutiques (${counts.shops})` },
          { id: 'users', label: `Utilisateurs (${counts.users})` },
          { id: 'products', label: `Produits (${counts.products})` },
          { id: 'orders', label: `Commandes & Paiements (${counts.orders})` },
          { id: 'reports', label: `Signalements (${counts.reports})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id as AdminSection)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap ${
              section === tab.id
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {section === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
              <p className="text-xs text-slate-500">Volume récent ({allOrders.length} cmd.)</p>
              <p className="text-lg sm:text-xl font-mono-num font-bold mt-1 truncate">{formatXOF(gmv)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
              <p className="text-xs text-slate-500">Commissions ({allOrders.length} cmd.)</p>
              <p className="text-lg sm:text-xl font-mono-num font-bold text-emerald-600 mt-1 truncate">{formatXOF(totalCommissions)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
              <p className="text-xs text-slate-500">Boutiques enregistrées</p>
              <p className="text-lg sm:text-xl font-mono-num font-bold mt-1">{counts.shops}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
              <p className="text-xs text-slate-500">Paiements enregistrés</p>
              <p className="text-lg sm:text-xl font-mono-num font-bold mt-1">{counts.payments}</p>
            </div>
          </div>

          <form
            onSubmit={handleSaveCommission}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 max-w-md space-y-3"
          >
            <h3 className="text-sm font-bold">Gestion des commissions</h3>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <input
                type="number"
                min={0}
                max={30}
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
                className="w-24 px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono-num"
              />
              <span className="text-sm text-slate-600 dark:text-slate-400">% par transaction</span>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {section === 'shops' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {allShops.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucune boutique enregistrée.</div>
          ) : (
            allShops.map((shop) => {
              const isBusy = busyActionId === shop.id;
              const logoUrl = failedLogos[shop.id]
                ? DEFAULT_SHOP_PLACEHOLDER
                : resolveMediaUrl(resolveShopAvatarUrl(shop), DEFAULT_SHOP_PLACEHOLDER);
              return (
                <div key={shop.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={logoUrl}
                      alt={shop.name}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedLogos((prev) => ({ ...prev, [shop.id]: true }))}
                      className="w-11 h-11 rounded-xl object-cover bg-slate-100 dark:bg-slate-800"
                    />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold">{shop.name}</span>
                        {shop.isVerified && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                      </div>
                      <p className="text-xs text-slate-500">{shop.city} · {shop.category} · {shop.phone}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleVerifyShop(shop)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${
                        shop.isVerified
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {shop.isVerified ? 'Vérifiée' : 'Vérifier la boutique'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleActiveShop(shop)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
                    >
                      {shop.isActive ? 'Suspendre' : 'Activer'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
          {hasMore.shops && (
            <div className="p-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreKey === 'shops'}
                onClick={() => void fetchCollectionPage('shops', true)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreKey === 'shops' ? 'Chargement...' : 'Charger plus de boutiques'}
              </button>
            </div>
          )}
        </div>
      )}

      {section === 'users' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {allUsers.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucun utilisateur inscrit.</div>
          ) : (
            allUsers.map((u) => (
              <div key={u.uid} className="p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{u.displayName}</p>
                  <p className="text-xs text-slate-500 break-all sm:break-words">
                    {u.email || 'Sans e-mail'} · {u.phone || 'Sans tél'} · {u.city || 'Dakar'}
                  </p>
                </div>
                <span className="text-xs font-semibold text-emerald-600 uppercase shrink-0">
                  {ROLE_LABELS[u.role] || u.role}
                </span>
              </div>
            ))
          )}
          {hasMore.users && (
            <div className="p-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreKey === 'users'}
                onClick={() => void fetchCollectionPage('users', true)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreKey === 'users' ? 'Chargement...' : 'Charger plus d’utilisateurs'}
              </button>
            </div>
          )}
        </div>
      )}

      {section === 'products' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {allProducts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucun produit publié.</div>
          ) : (
            allProducts.map((p) => (
              <div key={p.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{p.title}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {p.shopName} · <span className="font-mono-num">{formatXOF(p.price)}</span> · Stock : {p.stock}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyActionId === p.id}
                  onClick={() => handleDeleteProduct(p.id)}
                  className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 disabled:opacity-50"
                  aria-label="Supprimer le produit"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
          {hasMore.products && (
            <div className="p-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreKey === 'products'}
                onClick={() => void fetchCollectionPage('products', true)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreKey === 'products' ? 'Chargement...' : 'Charger plus de produits'}
              </button>
            </div>
          )}
        </div>
      )}

      {section === 'orders' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {allOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucune commande enregistrée.</div>
          ) : (
            allOrders.map((o) => (
              <div key={o.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">
                    #{o.id.slice(-8)} · {o.shopName} → {o.buyerName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatXOF(o.totalAmount)} · Paiement :{' '}
                    {PAYMENT_METHOD_LABELS[o.paymentMethod]?.label || o.paymentMethod} (
                    {PAYMENT_STATUS_LABELS[o.paymentStatus]?.label || o.paymentStatus}) · Statut :{' '}
                    {ORDER_STATUS_LABELS[o.orderStatus]?.label || o.orderStatus}
                  </p>
                </div>
                {o.orderStatus !== 'refunded' && (
                  <button
                    type="button"
                    disabled={busyActionId === o.id}
                    onClick={() => handleAdminRefund(o)}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Rembourser
                  </button>
                )}
              </div>
            ))
          )}
          {hasMore.orders && (
            <div className="p-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreKey === 'orders'}
                onClick={() => void fetchCollectionPage('orders', true)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreKey === 'orders' ? 'Chargement...' : 'Charger plus de commandes'}
              </button>
            </div>
          )}
        </div>
      )}

      {section === 'reports' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {allReports.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucun signalement ouvert.</div>
          ) : (
            allReports.map((rep) => (
              <div key={rep.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">
                    [{rep.targetType === 'user' ? 'Utilisateur' : rep.targetType === 'order' ? 'Commande' : rep.targetType}] {rep.targetId} ·{' '}
                    <span className={REPORT_STATUS_LABELS[rep.status]?.tone || 'text-amber-600'}>
                      {REPORT_STATUS_LABELS[rep.status]?.label || rep.status}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{rep.reason}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{formatRelativeDate(rep.createdAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyActionId === rep.id}
                    onClick={() => handleResolveReport(rep, 'resolved')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    Résoudre
                  </button>
                  <button
                    type="button"
                    disabled={busyActionId === rep.id}
                    onClick={() => handleResolveReport(rep, 'dismissed')}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
                  >
                    Ignorer
                  </button>
                </div>
              </div>
            ))
          )}
          {hasMore.reports && (
            <div className="p-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreKey === 'reports'}
                onClick={() => void fetchCollectionPage('reports', true)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loadingMoreKey === 'reports' ? 'Chargement...' : 'Charger plus de signalements'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
