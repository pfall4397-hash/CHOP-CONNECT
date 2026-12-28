import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { DocumentData, Firestore } from 'firebase/firestore';
import type {
  MerchantAccessState,
  MerchantSubscription,
  MerchantSubscriptionStatus,
  MerchantSubscriptionSummary,
  MerchantTrialStatus,
  SubscriptionAuditLog,
  SubscriptionPayment,
} from '../types/shopconnect';
import { DEMO_SHOP_IDS } from './format';

export const DEFAULT_SUBSCRIPTION_AMOUNT_XOF = 5000;
export const SUBSCRIPTION_DURATION_DAYS = 30;
export const TRIAL_DURATION_DAYS = 7;
export const CURRENCY_XOF = 'XOF' as const;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface ClientMerchantAccessEvaluation {
  allowed: boolean;
  state: MerchantAccessState;
  daysRemaining: number;
  isTrial: boolean;
  expiresAtMs: number | null;
}

export function toMillisSafe(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === 'object') {
    if ('toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
      const ms = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if ('seconds' in value && typeof (value as { seconds: unknown }).seconds === 'number') {
      return (value as { seconds: number }).seconds * 1000;
    }
    if ('_seconds' in value && typeof (value as { _seconds: unknown })._seconds === 'number') {
      return (value as { _seconds: number })._seconds * 1000;
    }
  }
  return null;
}

function toIsoSafe(value: unknown): string | null {
  const ms = toMillisSafe(value);
  return ms !== null ? new Date(ms).toISOString() : null;
}

export function evaluateMerchantAccessClient(
  data: DocumentData | null | undefined,
  nowMs = Date.now(),
): ClientMerchantAccessEvaluation {
  if (!data) {
    return { allowed: false, state: 'none', daysRemaining: 0, isTrial: false, expiresAtMs: null };
  }

  const status = typeof data.status === 'string' ? data.status : null;
  const trialStatus = typeof data.trialStatus === 'string' ? data.trialStatus : null;
  const expiresAtMs = toMillisSafe(data.expiresAt);
  const trialEndAtMs = toMillisSafe(data.trialEndAt);
  const hasUsedTrial = Boolean(data.hasUsedTrial);

  if (status === 'suspended') {
    return {
      allowed: false,
      state: 'suspended',
      daysRemaining: 0,
      isTrial: false,
      expiresAtMs: expiresAtMs ?? trialEndAtMs ?? null,
    };
  }

  if (status === 'active' && typeof expiresAtMs === 'number' && expiresAtMs > nowMs) {
    return {
      allowed: true,
      state: 'active',
      daysRemaining: Math.max(1, Math.ceil((expiresAtMs - nowMs) / DAY_MS)),
      isTrial: false,
      expiresAtMs,
    };
  }

  if (trialStatus === 'active' && typeof trialEndAtMs === 'number' && trialEndAtMs > nowMs) {
    return {
      allowed: true,
      state: 'trial_active',
      daysRemaining: Math.max(1, Math.ceil((trialEndAtMs - nowMs) / DAY_MS)),
      isTrial: true,
      expiresAtMs: trialEndAtMs,
    };
  }

  if (status === 'active' || status === 'expired') {
    return {
      allowed: false,
      state: 'expired',
      daysRemaining: 0,
      isTrial: false,
      expiresAtMs: expiresAtMs ?? null,
    };
  }

  if (trialStatus === 'active' || trialStatus === 'expired' || hasUsedTrial) {
    return {
      allowed: false,
      state: 'trial_expired',
      daysRemaining: 0,
      isTrial: true,
      expiresAtMs: trialEndAtMs ?? null,
    };
  }

  return { allowed: false, state: 'none', daysRemaining: 0, isTrial: false, expiresAtMs: null };
}

export function computeSubscriptionWindowClient(params: {
  existingStatus?: string | null;
  existingStartAtMs?: number | null;
  existingExpiresAtMs?: number | null;
  nowMs: number;
  durationDays?: number;
}) {
  const durationDays = params.durationDays ?? SUBSCRIPTION_DURATION_DAYS;
  const durationMs = durationDays * DAY_MS;
  const stillActive =
    params.existingStatus === 'active' &&
    typeof params.existingExpiresAtMs === 'number' &&
    params.existingExpiresAtMs > params.nowMs;

  if (stillActive && params.existingExpiresAtMs) {
    return {
      startAtMs: params.existingStartAtMs ?? params.nowMs,
      expiresAtMs: params.existingExpiresAtMs + durationMs,
      nextPaymentAtMs: params.existingExpiresAtMs + durationMs,
      durationDays,
    };
  }

  return {
    startAtMs: params.nowMs,
    expiresAtMs: params.nowMs + durationMs,
    nextPaymentAtMs: params.nowMs + durationMs,
    durationDays,
  };
}

export function serializeSubscriptionDoc(
  merchantId: string,
  data: DocumentData | undefined | null,
): MerchantSubscription | null {
  if (!data) return null;
  return {
    merchantId,
    status: (typeof data.status === 'string' ? data.status : 'pending') as MerchantSubscriptionStatus,
    amount: Number(data.amount || DEFAULT_SUBSCRIPTION_AMOUNT_XOF),
    currency: CURRENCY_XOF,
    durationDays: Number(data.durationDays || SUBSCRIPTION_DURATION_DAYS),
    startAt: toIsoSafe(data.startAt),
    expiresAt: toIsoSafe(data.expiresAt),
    nextPaymentAt: toIsoSafe(data.nextPaymentAt),
    lastPaymentId: typeof data.lastPaymentId === 'string' ? data.lastPaymentId : null,
    trialStatus: (typeof data.trialStatus === 'string' ? data.trialStatus : 'none') as MerchantTrialStatus,
    trialDurationDays: Number(data.trialDurationDays ?? TRIAL_DURATION_DAYS),
    trialStartAt: toIsoSafe(data.trialStartAt),
    trialEndAt: toIsoSafe(data.trialEndAt),
    hasUsedTrial: Boolean(data.hasUsedTrial),
    sentReminders: Array.isArray(data.sentReminders) ? (data.sentReminders as string[]) : [],
    createdAt: toIsoSafe(data.createdAt),
    updatedAt: toIsoSafe(data.updatedAt),
  };
}

export function serializePaymentDoc(id: string, data: DocumentData): SubscriptionPayment {
  return {
    id,
    merchantId: String(data.merchantId || ''),
    amount: Number(data.amount || DEFAULT_SUBSCRIPTION_AMOUNT_XOF),
    currency: CURRENCY_XOF,
    provider: 'wave',
    waveSessionId: typeof data.waveSessionId === 'string' ? data.waveSessionId : null,
    transactionId: typeof data.transactionId === 'string' ? data.transactionId : null,
    clientReference: String(data.clientReference || ''),
    status: (data.status as SubscriptionPayment['status']) || 'pending',
    paidAt: toIsoSafe(data.paidAt),
    createdAt: toIsoSafe(data.createdAt),
    updatedAt: toIsoSafe(data.updatedAt),
  };
}

export function serializeAuditLogDoc(id: string, data: DocumentData): SubscriptionAuditLog {
  return {
    id,
    merchantId: String(data.merchantId || ''),
    adminId: String(data.adminId || ''),
    adminEmail: typeof data.adminEmail === 'string' ? data.adminEmail : '',
    action: (data.action as SubscriptionAuditLog['action']) || 'activate',
    note: typeof data.note === 'string' ? data.note : '',
    previousStatus: typeof data.previousStatus === 'string' ? data.previousStatus : '',
    nextStatus: typeof data.nextStatus === 'string' ? data.nextStatus : '',
    previousPriceXof: typeof data.previousPriceXof === 'number' ? data.previousPriceXof : undefined,
    nextPriceXof: typeof data.nextPriceXof === 'number' ? data.nextPriceXof : undefined,
    createdAt: toIsoSafe(data.createdAt),
  };
}

export async function getClientSubscriptionPrice(db: Firestore): Promise<number> {
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'global'));
    if (snap.exists()) {
      const candidate = Number(snap.data()?.subscriptionAmountXof);
      if (Number.isFinite(candidate) && candidate >= 100 && candidate <= 1_000_000) {
        return Math.round(candidate);
      }
    }
  } catch {
    // Fallback to definitive default price
  }
  return DEFAULT_SUBSCRIPTION_AMOUNT_XOF;
}

export async function loadMerchantPaymentHistoryClient(
  db: Firestore,
  merchantId: string,
): Promise<SubscriptionPayment[]> {
  const q = query(
    collection(db, 'subscriptionPayments'),
    where('merchantId', '==', merchantId),
    limit(50),
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => serializePaymentDoc(d.id, d.data()))
    .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0));
}

export async function loadOrInitializeMerchantSubscriptionClient(
  db: Firestore,
  merchantId: string,
): Promise<MerchantSubscriptionSummary> {
  const priceXof = await getClientSubscriptionPrice(db);
  const subRef = doc(db, 'merchantSubscriptions', merchantId);
  let subSnap = await getDoc(subRef);
  let subData: DocumentData | null = subSnap.exists() ? subSnap.data() : null;

  if (!subData) {
    // Atomic one-time 7-day free trial initialization strictly enforced by Firestore rules
    const trialEndMs = Date.now() + TRIAL_DURATION_DAYS * DAY_MS;
    const trialEndTs = Timestamp.fromMillis(trialEndMs);
    const batch = writeBatch(db);

    batch.set(subRef, {
      merchantId,
      status: 'pending',
      amount: priceXof,
      currency: CURRENCY_XOF,
      durationDays: SUBSCRIPTION_DURATION_DAYS,
      startAt: null,
      expiresAt: null,
      nextPaymentAt: trialEndTs,
      lastPaymentId: null,
      trialStatus: 'active',
      trialDurationDays: TRIAL_DURATION_DAYS,
      trialStartAt: serverTimestamp(),
      trialEndAt: trialEndTs,
      hasUsedTrial: true,
      sentReminders: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'merchantTrials', merchantId), {
      identityHash: merchantId,
      merchantId,
      trialStartAt: serverTimestamp(),
      trialEndAt: trialEndTs,
      hasUsedTrial: true,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    subSnap = await getDoc(subRef);
    subData = subSnap.exists() ? subSnap.data() : null;
  }

  let lastPayment: SubscriptionPayment | null = null;
  try {
    const payments = await loadMerchantPaymentHistoryClient(db, merchantId);
    lastPayment = payments[0] || null;
  } catch {
    lastPayment = null;
  }

  return {
    subscription: serializeSubscriptionDoc(merchantId, subData),
    access: evaluateMerchantAccessClient(subData),
    priceXof,
    currency: CURRENCY_XOF,
    durationDays: SUBSCRIPTION_DURATION_DAYS,
    trialDurationDays: TRIAL_DURATION_DAYS,
    lastPayment,
    waveConfigured: false,
  };
}

export interface AdminMerchantSubRowClient {
  merchantId: string;
  displayName: string;
  email: string;
  phone: string;
  shopId: string | null;
  shopName: string | null;
  shopActive: boolean;
  subscription: MerchantSubscription | null;
  access: ClientMerchantAccessEvaluation;
}

export interface AdminSubsPayloadClient {
  priceXof: number;
  currency: 'XOF';
  durationDays: number;
  trialDurationDays: number;
  waveConfigured: boolean;
  webhookConfigured: boolean;
  kpis: {
    totalMerchants: number;
    activePaid: number;
    activeTrials: number;
    expiredOrSuspended: number;
    totalRevenueXof: number;
  };
  merchants: AdminMerchantSubRowClient[];
  payments: SubscriptionPayment[];
  auditLogs: SubscriptionAuditLog[];
}

export async function loadAdminSubscriptionsClient(db: Firestore): Promise<AdminSubsPayloadClient> {
  const [priceXof, subsSnap, usersSnap, shopsSnap, paymentsSnap, logsSnap] = await Promise.all([
    getClientSubscriptionPrice(db),
    getDocs(query(collection(db, 'merchantSubscriptions'), limit(200))),
    getDocs(query(collection(db, 'users'), where('role', '==', 'merchant'), limit(200))),
    getDocs(query(collection(db, 'shops'), limit(200))),
    getDocs(query(collection(db, 'subscriptionPayments'), limit(200))),
    getDocs(query(collection(db, 'subscriptionAuditLogs'), limit(100))),
  ]);

  const userMap = new Map<string, DocumentData>();
  usersSnap.docs.forEach((d) => userMap.set(d.id, d.data()));

  const shopMap = new Map<string, DocumentData & { id: string }>();
  shopsSnap.docs.forEach((d) => {
    const data = d.data();
    if (data.ownerId && !DEMO_SHOP_IDS.has(d.id)) {
      shopMap.set(String(data.ownerId), { id: d.id, ...data });
    }
  });

  const subMap = new Map<string, DocumentData>();
  subsSnap.docs.forEach((d) => subMap.set(d.id, d.data()));

  const allMerchantIds = new Set<string>([...userMap.keys(), ...subMap.keys()]);
  const nowMs = Date.now();
  const merchants: AdminMerchantSubRowClient[] = Array.from(allMerchantIds).map((merchantId) => {
    const user = userMap.get(merchantId);
    const shop = shopMap.get(merchantId);
    const subData = subMap.get(merchantId) || null;
    return {
      merchantId,
      displayName: String(user?.displayName || 'Commerçant'),
      email: String(user?.email || ''),
      phone: String(user?.phone || ''),
      shopId: shop ? String(shop.id) : null,
      shopName: shop ? String(shop.name || '') : null,
      shopActive: shop ? Boolean(shop.isActive) : false,
      subscription: serializeSubscriptionDoc(merchantId, subData),
      access: evaluateMerchantAccessClient(subData, nowMs),
    };
  });

  const payments = paymentsSnap.docs
    .map((d) => serializePaymentDoc(d.id, d.data()))
    .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0));

  const auditLogs = logsSnap.docs
    .map((d) => serializeAuditLogDoc(d.id, d.data()))
    .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0))
    .slice(0, 60);

  return {
    priceXof,
    currency: CURRENCY_XOF,
    durationDays: SUBSCRIPTION_DURATION_DAYS,
    trialDurationDays: TRIAL_DURATION_DAYS,
    waveConfigured: false,
    webhookConfigured: false,
    kpis: {
      totalMerchants: merchants.length,
      activePaid: merchants.filter((m) => m.access.state === 'active').length,
      activeTrials: merchants.filter((m) => m.access.state === 'trial_active').length,
      expiredOrSuspended: merchants.filter((m) => !m.access.allowed).length,
      totalRevenueXof: payments
        .filter((p) => p.status === 'succeeded')
        .reduce((sum, p) => sum + p.amount, 0),
    },
    merchants,
    payments: payments.slice(0, 100),
    auditLogs,
  };
}

function makeShortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export async function runAdminSubscriptionActionClient(
  db: Firestore,
  params: {
    merchantId: string;
    action: 'activate' | 'extend_30d' | 'suspend';
    note: string;
    adminId: string;
    adminEmail: string;
  },
): Promise<void> {
  const { merchantId, action, adminId, adminEmail } = params;
  const note = params.note.trim().slice(0, 300);
  const priceXof = await getClientSubscriptionPrice(db);
  const subRef = doc(db, 'merchantSubscriptions', merchantId);
  const subSnap = await getDoc(subRef);
  const existing = subSnap.exists() ? subSnap.data() : {};
  const previousStatus = String(existing.status || 'none');
  const nowMs = Date.now();

  let nextStatus: MerchantSubscriptionStatus = (existing.status as MerchantSubscriptionStatus) || 'pending';
  let startAtValue: unknown = existing.startAt ?? null;
  let expiresAtValue: unknown = existing.expiresAt ?? null;
  let nextPaymentAtValue: unknown = existing.nextPaymentAt ?? null;
  let expiresAtMsForNotif = nowMs;

  if (action === 'suspend') {
    nextStatus = 'suspended';
  } else {
    const win = computeSubscriptionWindowClient({
      existingStatus: action === 'extend_30d' ? previousStatus : 'expired',
      existingStartAtMs: toMillisSafe(existing.startAt),
      existingExpiresAtMs: toMillisSafe(existing.expiresAt),
      nowMs,
      durationDays: SUBSCRIPTION_DURATION_DAYS,
    });
    nextStatus = 'active';
    startAtValue = Timestamp.fromMillis(win.startAtMs);
    expiresAtValue = Timestamp.fromMillis(win.expiresAtMs);
    nextPaymentAtValue = expiresAtValue;
    expiresAtMsForNotif = win.expiresAtMs;
  }

  const batch = writeBatch(db);
  batch.set(subRef, {
    merchantId,
    status: nextStatus,
    amount: Number(existing.amount || priceXof),
    currency: CURRENCY_XOF,
    durationDays: SUBSCRIPTION_DURATION_DAYS,
    startAt: startAtValue,
    expiresAt: expiresAtValue,
    nextPaymentAt: nextPaymentAtValue,
    lastPaymentId: existing.lastPaymentId ?? null,
    trialStatus: action === 'suspend'
      ? (typeof existing.trialStatus === 'string' ? existing.trialStatus : 'none')
      : (existing.hasUsedTrial ? 'converted' : 'none'),
    trialDurationDays: Number(existing.trialDurationDays ?? TRIAL_DURATION_DAYS),
    trialStartAt: existing.trialStartAt ?? null,
    trialEndAt: existing.trialEndAt ?? null,
    hasUsedTrial: Boolean(existing.hasUsedTrial),
    sentReminders: Array.isArray(existing.sentReminders) ? existing.sentReminders.slice(-40) : [],
    createdAt: subSnap.exists() && existing.createdAt ? existing.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const logId = makeShortId('sublog');
  batch.set(doc(db, 'subscriptionAuditLogs', logId), {
    id: logId,
    merchantId,
    adminId,
    adminEmail: adminEmail.slice(0, 120),
    action,
    note: note || `Action administrateur : ${action}`,
    previousStatus,
    nextStatus,
    createdAt: serverTimestamp(),
  });

  const notifId = makeShortId('notif_adminsub');
  batch.set(doc(db, 'notifications', notifId), {
    id: notifId,
    recipientId: merchantId,
    senderId: adminId,
    title:
      action === 'suspend'
        ? 'Abonnement commerçant suspendu'
        : action === 'extend_30d'
          ? 'Abonnement prolongé de 30 jours'
          : 'Abonnement activé (30 jours)',
    body: (
      action === 'suspend'
        ? `Votre abonnement a été suspendu par l'administration.${note ? ` Motif : ${note}` : ''}`
        : `Votre abonnement est actif jusqu'au ${new Date(expiresAtMsForNotif).toLocaleDateString('fr-FR')}.${note ? ` Note : ${note}` : ''}`
    ).slice(0, 300),
    type: 'system',
    linkTab: 'profil',
    read: false,
    createdAt: serverTimestamp(),
  });

  // Sync merchant shops visibility (exclude demo shops)
  const shopsSnap = await getDocs(query(collection(db, 'shops'), where('ownerId', '==', merchantId), limit(10)));
  shopsSnap.docs.forEach((d) => {
    if (DEMO_SHOP_IDS.has(d.id)) return;
    const isActive = action !== 'suspend';
    if (d.data()?.isActive !== isActive) {
      batch.update(d.ref, {
        isActive,
        updatedAt: serverTimestamp(),
      });
    }
  });

  await batch.commit();
}

export async function updateAdminSubscriptionPriceClient(
  db: Firestore,
  params: {
    amountXof: number;
    note: string;
    adminId: string;
    adminEmail: string;
  },
): Promise<{ priceXof: number; previousPriceXof: number }> {
  const nextPrice = Math.round(params.amountXof);
  const note = params.note.trim().slice(0, 300);
  const settingsRef = doc(db, 'platformSettings', 'global');
  const snap = await getDoc(settingsRef);
  const existing = snap.exists() ? snap.data() : {};
  const previousPrice =
    typeof existing.subscriptionAmountXof === 'number' && Number.isFinite(existing.subscriptionAmountXof)
      ? Math.round(existing.subscriptionAmountXof)
      : DEFAULT_SUBSCRIPTION_AMOUNT_XOF;
  const commissionRate =
    typeof existing.commissionRate === 'number' &&
    existing.commissionRate >= 0 &&
    existing.commissionRate <= 0.3
      ? existing.commissionRate
      : 0.05;

  const batch = writeBatch(db);
  batch.set(
    settingsRef,
    {
      commissionRate,
      subscriptionAmountXof: nextPrice,
      ...(typeof existing.freeLaunchMode === 'boolean' ? { freeLaunchMode: existing.freeLaunchMode } : {}),
      ...(typeof existing.wavePaymentsEnabled === 'boolean' ? { wavePaymentsEnabled: existing.wavePaymentsEnabled } : {}),
      seeded: Boolean(existing.seeded),
      updatedBy: params.adminId,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  const logId = makeShortId('sublog');
  batch.set(doc(db, 'subscriptionAuditLogs', logId), {
    id: logId,
    merchantId: 'global',
    adminId: params.adminId,
    adminEmail: params.adminEmail.slice(0, 120),
    action: 'price_change',
    note: note || `Tarif futur mis à jour : ${previousPrice} → ${nextPrice} XOF`,
    previousPriceXof: previousPrice,
    nextPriceXof: nextPrice,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { priceXof: nextPrice, previousPriceXof: previousPrice };
}
