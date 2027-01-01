import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { DocumentData, Firestore } from 'firebase-admin/firestore';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import {
  CURRENCY_XOF,
  DEFAULT_SUBSCRIPTION_AMOUNT_XOF,
  SUBSCRIPTION_DURATION_DAYS,
  TRIAL_DURATION_DAYS,
  computeSubscriptionWindow,
  computeTrialWindow,
  evaluateMerchantAccess,
  getDueReminderThresholds,
  hashTrialIdentity,
  toMillisSafe,
  validateWaveSessionActivation,
  verifyWaveWebhookSignature,
} from './src/utils/subscription.ts';
import type { WaveCheckoutSessionPayload } from './src/utils/subscription.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/3gpp': '.3gp',
  'video/x-m4v': '.m4v',
  'video/ogg': '.ogv',
  'video/x-matroska': '.mkv',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
};

function getBaseMime(mimetype: string): string {
  return mimetype.split(';')[0].trim().toLowerCase();
}

const MAX_UPLOAD_BYTES = 16 * 1024 * 1024; // Accepte les vidéos jusqu'à 15 Mo (15 MiB inclus)

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_EXT[getBaseMime(file.mimetype)];
    if (!ext) {
      cb(new Error('Type de fichier non autorisé'), '');
      return;
    }
    const safeName = `${Date.now()}_${crypto.randomUUID()}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_EXT[getBaseMime(file.mimetype)]) {
      cb(null, true);
    } else {
      cb(new Error('Format média non supporté (images, vidéos MP4/WebM/MOV ou audio uniquement)'));
    }
  },
});

const app = express();
app.set('trust proxy', true);

// Normalize AI Studio preview numeric path prefix (e.g. /8316/api/... -> /api/...)
app.use((req: Request, _res: Response, next) => {
  if (/^\/[0-9]+(?=\/(?:api|uploads)(?:\/|\?|$))/.test(req.url)) {
    req.url = req.url.replace(/^\/[0-9]+/, '');
  }
  next();
});

// IMPORTANT: Wave webhook MUST receive raw body BEFORE express.json() parses it.
app.post(
  '/api/webhooks/wave',
  express.raw({ type: 'application/json', limit: '1mb' }),
  async (req: Request, res: Response) => {
    const db = getAdminDb(res);
    if (!db) return;

    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : '', 'utf8');

    const verification = verifyWaveWebhookSignature({
      rawBody,
      signatureHeader: req.header('Wave-Signature') || req.header('wave-signature'),
      webhookSecret: process.env.WAVE_WEBHOOK_SECRET,
      maxSkewSec: 300,
    });

    if (!verification.ok) {
      res.status(401).json({ error: verification.reason || 'Signature Wave invalide' });
      return;
    }

    let event: {
      type?: string;
      data?: WaveCheckoutSessionPayload;
    };
    try {
      event = JSON.parse(rawBody.toString('utf8')) as {
        type?: string;
        data?: WaveCheckoutSessionPayload;
      };
    } catch {
      res.status(400).json({ error: 'Corps JSON webhook invalide' });
      return;
    }

    const eventType = typeof event?.type === 'string' ? event.type.trim() : '';
    const session = event?.data;
    if (!eventType || !session || typeof session !== 'object') {
      res.status(400).json({ error: 'Événement webhook incomplet' });
      return;
    }

    if (eventType === 'checkout.session.completed') {
      try {
        const result = await activateSubscriptionFromVerifiedSession(db, session, {
          source: 'webhook',
        });
        if (!result.ok) {
          res.status(result.statusCode).json({ error: result.reason });
          return;
        }
        res.status(200).json({
          received: true,
          processed: !result.alreadyProcessed,
          alreadyProcessed: result.alreadyProcessed,
        });
        return;
      } catch (err) {
        console.error('Webhook Wave activation error:', err instanceof Error ? err.message : err);
        res.status(500).json({ error: 'Erreur serveur lors de l’activation de l’abonnement' });
        return;
      }
    }

    if (eventType === 'checkout.session.payment_failed') {
      try {
        const paymentRef = await findSubscriptionPaymentRef(db, {
          waveSessionId: session.id,
          clientReference: session.client_reference,
        });
        if (paymentRef) {
          await db.runTransaction(async (tx) => {
            const snap = await tx.get(paymentRef);
            if (!snap.exists) return;
            const current = snap.data() || {};
            if (current.status === 'succeeded') return; // Never downgrade succeeded payment
            tx.update(paymentRef, {
              status: 'failed',
              updatedAt: Timestamp.now(),
            });
          });
        }
        res.status(200).json({ received: true, status: 'failed_recorded' });
        return;
      } catch (err) {
        console.error('Webhook Wave failure error:', err instanceof Error ? err.message : err);
        res.status(500).json({ error: 'Erreur lors de l’enregistrement de l’échec de paiement' });
        return;
      }
    }

    res.status(200).json({ received: true, ignored: true });
  },
);

app.use(express.json({ limit: '1mb' }));
app.use((_req: Request, res: Response, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  next();
});

const CORS_ORIGIN = (process.env.CORS_ORIGIN || '').trim();
if (CORS_ORIGIN) {
  const allowedOrigins = new Set(
    CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== '*'),
  );
  if (allowedOrigins.size > 0) {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
      next();
    });
  }
}

// Static serving of uploaded product photos, short videos & voice notes
app.use('/uploads', (req: Request, res: Response, next) => {
  if (req.path.split('/').some((seg) => seg.startsWith('.'))) {
    res.status(404).json({ error: 'Fichier introuvable' });
    return;
  }
  next();
});
app.use('/uploads', express.static(UPLOADS_DIR, {
  dotfiles: 'deny',
  maxAge: '7d',
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  },
}));
app.use('/uploads', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Fichier introuvable' });
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'SHOP CONNECT API', timestamp: new Date().toISOString() });
});

interface FirebaseAppletConfig {
  projectId?: unknown;
  firestoreDatabaseId?: unknown;
}

function loadFirebaseAppletConfig(): { projectId: string | null; databaseId: string | null } {
  try {
    const raw = fs.readFileSync(path.resolve(ROOT_DIR, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    const rawProjectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    const rawDbId = typeof parsed.firestoreDatabaseId === 'string' ? parsed.firestoreDatabaseId.trim() : '';
    return {
      projectId: !rawProjectId || rawProjectId === 'remixed-project-id' ? null : rawProjectId,
      databaseId: !rawDbId ? null : rawDbId,
    };
  } catch {
    return { projectId: null, databaseId: null };
  }
}

const appletConfig = loadFirebaseAppletConfig();
const FIREBASE_PROJECT_ID =
  (process.env.FIREBASE_PROJECT_ID || '').trim() || appletConfig.projectId;
const FIRESTORE_DATABASE_ID =
  (process.env.FIRESTORE_DATABASE_ID || '').trim() || appletConfig.databaseId || '(default)';

const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

const firebaseAdminApp = FIREBASE_PROJECT_ID
  ? (getApps().length
      ? getApp()
      : initializeApp({
          projectId: FIREBASE_PROJECT_ID,
          ...(serviceAccountPath
            ? {
                credential: cert(
                  JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'))
                ),
              }
            : {}),
        }))
  : null;

const adminDb: Firestore | null = firebaseAdminApp
  ? getFirestore(firebaseAdminApp, FIRESTORE_DATABASE_ID)
  : null;

const DEMO_SHOP_IDS = new Set([
  'shop_teranga_wax',
  'shop_almadies_tech',
  'shop_niayes_botanica',
  'shop_goree_artisanat',
]);

const DEFAULT_PAGES_APP_URL = 'https://pfall4397-hash.github.io/CHOP-CONNECT';

function getAdminDb(res: Response): Firestore | null {
  if (!adminDb) {
    res.status(503).json({
      error: 'Base de données serveur Firestore non configurée.',
    });
    return null;
  }
  return adminDb;
}

function serializeTimestamp(val: unknown): string | null {
  const ms = toMillisSafe(val);
  return ms !== null ? new Date(ms).toISOString() : null;
}

function serializeSubscriptionDoc(merchantId: string, data: DocumentData | undefined | null) {
  if (!data) return null;
  return {
    merchantId,
    status: (data.status as string) || 'pending',
    amount: Number(data.amount || DEFAULT_SUBSCRIPTION_AMOUNT_XOF),
    currency: 'XOF' as const,
    durationDays: Number(data.durationDays || SUBSCRIPTION_DURATION_DAYS),
    startAt: serializeTimestamp(data.startAt),
    expiresAt: serializeTimestamp(data.expiresAt),
    nextPaymentAt: serializeTimestamp(data.nextPaymentAt),
    lastPaymentId: typeof data.lastPaymentId === 'string' ? data.lastPaymentId : null,
    trialStatus: (data.trialStatus as string) || 'none',
    trialDurationDays: Number(data.trialDurationDays || TRIAL_DURATION_DAYS),
    trialStartAt: serializeTimestamp(data.trialStartAt),
    trialEndAt: serializeTimestamp(data.trialEndAt),
    hasUsedTrial: Boolean(data.hasUsedTrial),
    sentReminders: Array.isArray(data.sentReminders) ? (data.sentReminders as string[]) : [],
    createdAt: serializeTimestamp(data.createdAt),
    updatedAt: serializeTimestamp(data.updatedAt),
  };
}

function serializePaymentDoc(id: string, data: DocumentData) {
  return {
    id,
    merchantId: String(data.merchantId || ''),
    amount: Number(data.amount || DEFAULT_SUBSCRIPTION_AMOUNT_XOF),
    currency: 'XOF' as const,
    provider: 'wave' as const,
    waveSessionId: typeof data.waveSessionId === 'string' ? data.waveSessionId : null,
    transactionId: typeof data.transactionId === 'string' ? data.transactionId : null,
    clientReference: String(data.clientReference || ''),
    status: (data.status as 'pending' | 'succeeded' | 'failed' | 'cancelled') || 'pending',
    paidAt: serializeTimestamp(data.paidAt),
    createdAt: serializeTimestamp(data.createdAt),
    updatedAt: serializeTimestamp(data.updatedAt),
  };
}

function serializeAuditLogDoc(id: string, data: DocumentData) {
  return {
    id,
    merchantId: String(data.merchantId || ''),
    adminId: String(data.adminId || ''),
    adminEmail: typeof data.adminEmail === 'string' ? data.adminEmail : '',
    action: String(data.action || ''),
    note: typeof data.note === 'string' ? data.note : '',
    previousStatus: typeof data.previousStatus === 'string' ? data.previousStatus : '',
    nextStatus: typeof data.nextStatus === 'string' ? data.nextStatus : '',
    previousPriceXof: typeof data.previousPriceXof === 'number' ? data.previousPriceXof : undefined,
    nextPriceXof: typeof data.nextPriceXof === 'number' ? data.nextPriceXof : undefined,
    createdAt: serializeTimestamp(data.createdAt),
  };
}

function buildAccessFromData(data: DocumentData | undefined | null, nowMs = Date.now()) {
  if (!data) return evaluateMerchantAccess(null, nowMs);
  return evaluateMerchantAccess(
    {
      status: typeof data.status === 'string' ? data.status : null,
      startAtMs: toMillisSafe(data.startAt),
      expiresAtMs: toMillisSafe(data.expiresAt),
      trialStatus: typeof data.trialStatus === 'string' ? data.trialStatus : null,
      trialStartAtMs: toMillisSafe(data.trialStartAt),
      trialEndAtMs: toMillisSafe(data.trialEndAt),
      hasUsedTrial: Boolean(data.hasUsedTrial),
    },
    nowMs,
  );
}

async function getConfiguredSubscriptionPrice(db: Firestore): Promise<number> {
  try {
    const snap = await db.collection('platformSettings').doc('global').get();
    if (snap.exists) {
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

async function getLaunchSettings(
  db: Firestore,
): Promise<{ freeLaunchMode: boolean; wavePaymentsEnabled: boolean }> {
  try {
    const snap = await db.collection('platformSettings').doc('global').get();
    if (snap.exists) {
      const data = snap.data() || {};
      return {
        freeLaunchMode: typeof data.freeLaunchMode === 'boolean' ? data.freeLaunchMode : true,
        wavePaymentsEnabled: typeof data.wavePaymentsEnabled === 'boolean' ? data.wavePaymentsEnabled : false,
      };
    }
  } catch {
    // Default safely to free launch mode with Wave disabled
  }
  return { freeLaunchMode: true, wavePaymentsEnabled: false };
}

async function setMerchantShopsActive(db: Firestore, merchantId: string, isActive: boolean) {
  const shopsSnap = await db.collection('shops').where('ownerId', '==', merchantId).get();
  if (shopsSnap.empty) return;
  const batch = db.batch();
  let updates = 0;
  const now = Timestamp.now();
  for (const docSnap of shopsSnap.docs) {
    if (DEMO_SHOP_IDS.has(docSnap.id)) continue;
    const currentActive = docSnap.data()?.isActive;
    if (currentActive !== isActive) {
      batch.update(docSnap.ref, { isActive, updatedAt: now });
      updates += 1;
    }
  }
  if (updates > 0) {
    await batch.commit();
  }
}

async function ensureMerchantTrial(
  db: Firestore,
  merchantId: string,
  email: string,
  priceXof: number,
): Promise<{ data: DocumentData; trialCreated: boolean; trialBlockedByLedger: boolean }> {
  const subRef = db.collection('merchantSubscriptions').doc(merchantId);
  const uidHash = hashTrialIdentity(`uid:${merchantId}`);
  const emailNormalized = email.trim().toLowerCase();
  const emailHash = emailNormalized ? hashTrialIdentity(`email:${emailNormalized}`) : '';
  const uidTrialRef = db.collection('merchantTrials').doc(uidHash);
  const emailTrialRef = emailHash ? db.collection('merchantTrials').doc(emailHash) : null;

  return db.runTransaction(async (tx) => {
    const subSnap = await tx.get(subRef);
    if (subSnap.exists) {
      return {
        data: subSnap.data() || {},
        trialCreated: false,
        trialBlockedByLedger: false,
      };
    }

    const uidTrialSnap = await tx.get(uidTrialRef);
    const emailTrialSnap = emailTrialRef ? await tx.get(emailTrialRef) : null;
    const alreadyUsed = uidTrialSnap.exists || Boolean(emailTrialSnap?.exists);
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);

    if (alreadyUsed) {
      const blockedDoc: DocumentData = {
        merchantId,
        status: 'expired',
        amount: priceXof,
        currency: CURRENCY_XOF,
        durationDays: SUBSCRIPTION_DURATION_DAYS,
        startAt: null,
        expiresAt: null,
        nextPaymentAt: null,
        lastPaymentId: null,
        trialStatus: 'expired',
        trialDurationDays: TRIAL_DURATION_DAYS,
        trialStartAt: null,
        trialEndAt: null,
        hasUsedTrial: true,
        sentReminders: [],
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      tx.set(subRef, blockedDoc);
      return { data: blockedDoc, trialCreated: false, trialBlockedByLedger: true };
    }

    const trial = computeTrialWindow(nowMs, TRIAL_DURATION_DAYS);
    const trialStartTs = Timestamp.fromMillis(trial.trialStartAtMs);
    const trialEndTs = Timestamp.fromMillis(trial.trialEndAtMs);

    const subDoc: DocumentData = {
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
      trialDurationDays: trial.trialDurationDays,
      trialStartAt: trialStartTs,
      trialEndAt: trialEndTs,
      hasUsedTrial: true,
      sentReminders: [],
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    tx.set(subRef, subDoc);
    tx.set(uidTrialRef, {
      identityHash: uidHash,
      merchantId,
      startedAt: trialStartTs,
      expiresAt: trialEndTs,
    });
    if (emailTrialRef && emailHash) {
      tx.set(emailTrialRef, {
        identityHash: emailHash,
        merchantId,
        startedAt: trialStartTs,
        expiresAt: trialEndTs,
      });
    }

    return { data: subDoc, trialCreated: true, trialBlockedByLedger: false };
  });
}

async function syncMerchantExpiry(db: Firestore, merchantId: string, data: DocumentData): Promise<DocumentData> {
  const launch = await getLaunchSettings(db);
  if (launch.freeLaunchMode) {
    // Never deactivate shops or enforce expiry while free launch mode is active
    return data;
  }
  const nowMs = Date.now();
  const status = typeof data.status === 'string' ? data.status : 'pending';
  const trialStatus = typeof data.trialStatus === 'string' ? data.trialStatus : 'none';
  const expiresAtMs = toMillisSafe(data.expiresAt);
  const trialEndAtMs = toMillisSafe(data.trialEndAt);
  const updates: Record<string, unknown> = {};

  const paidExpired = status === 'active' && typeof expiresAtMs === 'number' && expiresAtMs <= nowMs;
  const trialExpired = trialStatus === 'active' && typeof trialEndAtMs === 'number' && trialEndAtMs <= nowMs;

  if (paidExpired) {
    updates.status = 'expired';
  }
  if (trialExpired) {
    updates.trialStatus = 'expired';
    if (status === 'pending') {
      updates.status = 'expired';
    }
  }

  if (Object.keys(updates).length > 0) {
    updates.updatedAt = Timestamp.now();
    await db.collection('merchantSubscriptions').doc(merchantId).update(updates);
    const merged = { ...data, ...updates };
    const access = buildAccessFromData(merged, nowMs);
    if (!access.allowed) {
      await setMerchantShopsActive(db, merchantId, false);
    }
    return merged;
  }

  const access = buildAccessFromData(data, nowMs);
  if (status === 'suspended' || status === 'expired' || (!access.allowed && (trialStatus === 'expired' || paidExpired))) {
    await setMerchantShopsActive(db, merchantId, false);
  }
  return data;
}

async function findSubscriptionPaymentRef(
  db: Firestore,
  params: { waveSessionId?: string | null; clientReference?: string | null },
) {
  if (params.waveSessionId && typeof params.waveSessionId === 'string') {
    const snap = await db
      .collection('subscriptionPayments')
      .where('waveSessionId', '==', params.waveSessionId.trim())
      .limit(1)
      .get();
    if (!snap.empty) return snap.docs[0].ref;
  }
  if (params.clientReference && typeof params.clientReference === 'string') {
    const snap = await db
      .collection('subscriptionPayments')
      .where('clientReference', '==', params.clientReference.trim())
      .limit(1)
      .get();
    if (!snap.empty) return snap.docs[0].ref;
  }
  return null;
}

async function activateSubscriptionFromVerifiedSession(
  db: Firestore,
  session: WaveCheckoutSessionPayload,
  options: { source: 'webhook' | 'verify'; expectedMerchantId?: string },
): Promise<
  | { ok: true; alreadyProcessed: boolean; merchantId: string; paymentId: string; subscription: DocumentData }
  | { ok: false; statusCode: number; reason: string }
> {
  const paymentRef = await findSubscriptionPaymentRef(db, {
    waveSessionId: session.id,
    clientReference: session.client_reference,
  });
  if (!paymentRef) {
    return { ok: false, statusCode: 404, reason: 'Transaction d’abonnement introuvable' };
  }

  const nowMs = Date.now();
  const nowTs = Timestamp.fromMillis(nowMs);

  const txResult = await db.runTransaction(async (tx) => {
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists) {
      return { ok: false as const, statusCode: 404, reason: 'Transaction introuvable' };
    }
    const payment = paymentSnap.data() || {};
    const merchantId = String(payment.merchantId || '');
    if (!merchantId) {
      return { ok: false as const, statusCode: 400, reason: 'Commerçant associé manquant' };
    }
    if (options.expectedMerchantId && merchantId !== options.expectedMerchantId) {
      return { ok: false as const, statusCode: 403, reason: 'Transaction non associée à ce compte' };
    }

    const expectedRef = String(payment.clientReference || '');
    const expectedAmount = Number(payment.amount || DEFAULT_SUBSCRIPTION_AMOUNT_XOF);
    const expectedCurrency = String(payment.currency || CURRENCY_XOF);

    const validation = validateWaveSessionActivation({
      session,
      expectedRef,
      expectedAmount,
      expectedCurrency,
    });
    if (!validation.ok) {
      return { ok: false as const, statusCode: 400, reason: validation.reason || 'Validation Wave échouée' };
    }

    const subRef = db.collection('merchantSubscriptions').doc(merchantId);
    const subSnap = await tx.get(subRef);
    const existingSub = subSnap.exists ? (subSnap.data() || {}) : {};

    // Idempotency guarantee: never extend twice for the same payment!
    if (payment.status === 'succeeded') {
      return {
        ok: true as const,
        alreadyProcessed: true,
        merchantId,
        paymentId: paymentSnap.id,
        subscription: existingSub,
      };
    }

    const window = computeSubscriptionWindow({
      existingStatus: typeof existingSub.status === 'string' ? existingSub.status : null,
      existingStartAtMs: toMillisSafe(existingSub.startAt),
      existingExpiresAtMs: toMillisSafe(existingSub.expiresAt),
      nowMs,
      durationDays: SUBSCRIPTION_DURATION_DAYS,
    });

    const startTs = Timestamp.fromMillis(window.startAtMs);
    const expiresTs = Timestamp.fromMillis(window.expiresAtMs);

    tx.update(paymentRef, {
      status: 'succeeded',
      waveSessionId: session.id || payment.waveSessionId || null,
      transactionId:
        typeof session.transaction_id === 'string' && session.transaction_id.trim()
          ? session.transaction_id.trim()
          : (session.id || null),
      paidAt: nowTs,
      updatedAt: nowTs,
      verifiedVia: options.source,
    });

    const nextSubData: DocumentData = {
      merchantId,
      status: 'active',
      amount: expectedAmount,
      currency: CURRENCY_XOF,
      durationDays: SUBSCRIPTION_DURATION_DAYS,
      startAt: startTs,
      expiresAt: expiresTs,
      nextPaymentAt: expiresTs,
      lastPaymentId: paymentSnap.id,
      trialStatus: existingSub.hasUsedTrial ? 'converted' : 'none',
      trialDurationDays: Number(existingSub.trialDurationDays || TRIAL_DURATION_DAYS),
      trialStartAt: existingSub.trialStartAt ?? null,
      trialEndAt: existingSub.trialEndAt ?? null,
      hasUsedTrial: Boolean(existingSub.hasUsedTrial),
      sentReminders: Array.isArray(existingSub.sentReminders) ? existingSub.sentReminders : [],
      createdAt: existingSub.createdAt ?? nowTs,
      updatedAt: nowTs,
    };
    tx.set(subRef, nextSubData, { merge: true });

    const notifId = `notif_sub_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const notifRef = db.collection('notifications').doc(notifId);
    tx.set(notifRef, {
      id: notifId,
      recipientId: merchantId,
      title: window.extendedFromExisting ? 'Abonnement renouvelé (+30 jours)' : 'Abonnement activé (30 jours)',
      body: `Votre paiement Wave de ${expectedAmount.toLocaleString('fr-FR')} FCFA a été confirmé. Votre boutique est active jusqu'au ${new Date(window.expiresAtMs).toLocaleDateString('fr-FR')}.`,
      type: 'payment',
      linkTab: 'profil',
      read: false,
      createdAt: nowTs,
    });

    return {
      ok: true as const,
      alreadyProcessed: false,
      merchantId,
      paymentId: paymentSnap.id,
      subscription: nextSubData,
    };
  });

  if (txResult.ok && !txResult.alreadyProcessed) {
    await setMerchantShopsActive(db, txResult.merchantId, true).catch(() => undefined);
  }

  return txResult;
}

async function buildMerchantSubscriptionSummary(db: Firestore, merchantId: string, subData: DocumentData | null) {
  const priceXof = await getConfiguredSubscriptionPrice(db);
  const access = buildAccessFromData(subData);
  let lastPayment: ReturnType<typeof serializePaymentDoc> | null = null;
  try {
    const paySnap = await db
      .collection('subscriptionPayments')
      .where('merchantId', '==', merchantId)
      .orderBy('createdAt', 'desc')
      .limit(1)
      .get();
    if (!paySnap.empty) {
      lastPayment = serializePaymentDoc(paySnap.docs[0].id, paySnap.docs[0].data());
    }
  } catch {
    // Fallback without composite index
    const paySnap = await db
      .collection('subscriptionPayments')
      .where('merchantId', '==', merchantId)
      .limit(20)
      .get();
    if (!paySnap.empty) {
      const sorted = paySnap.docs
        .map((d) => serializePaymentDoc(d.id, d.data()))
        .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0));
      lastPayment = sorted[0] || null;
    }
  }

  return {
    subscription: serializeSubscriptionDoc(merchantId, subData),
    access,
    priceXof,
    currency: CURRENCY_XOF,
    durationDays: SUBSCRIPTION_DURATION_DAYS,
    trialDurationDays: TRIAL_DURATION_DAYS,
    lastPayment,
    waveConfigured: Boolean(cleanEnvValue(process.env.WAVE_API_KEY)),
  };
}

function getSubscriptionReturnUrls() {
  const appBase = (
    cleanEnvValue(process.env.APP_URL) || DEFAULT_PAGES_APP_URL
  ).replace(/\/+$/, '');
  const successBase = cleanEnvValue(process.env.WAVE_SUCCESS_URL) || `${appBase}/?subscription=success`;
  const errorBase = cleanEnvValue(process.env.WAVE_ERROR_URL) || `${appBase}/?subscription=error`;
  return { successBase, errorBase };
}

interface VerifiedBearerUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

async function requireFirebaseUser(req: Request, res: Response): Promise<VerifiedBearerUser | null> {
  if (!firebaseAdminApp) {
    res.status(503).json({ error: 'Configuration Firebase serveur indisponible' });
    return null;
  }
  const authHeader = req.header('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const idToken = match ? match[1].trim() : '';
  if (!idToken || idToken.length > 8192) {
    res.status(401).json({ error: 'Authentification requise (jeton Firebase manquant)' });
    return null;
  }
  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    return {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name.trim() : '',
    };
  } catch {
    res.status(401).json({ error: 'Session expirée ou invalide. Reconnectez-vous puis réessayez.' });
    return null;
  }
}

const BOOTSTRAP_ADMIN_EMAIL = 'pfall4397@gmail.com';

async function requireVerifiedFirebaseUser(req: Request, res: Response): Promise<VerifiedBearerUser | null> {
  const caller = await requireFirebaseUser(req, res);
  if (!caller) return null;
  if (!caller.emailVerified) {
    res.status(403).json({ error: 'Veuillez vérifier votre adresse e-mail avant d’effectuer cette action.' });
    return null;
  }
  return caller;
}

async function isAdminCaller(db: Firestore, caller: VerifiedBearerUser): Promise<boolean> {
  if (caller.emailVerified && caller.email === BOOTSTRAP_ADMIN_EMAIL) return true;
  try {
    const adminDoc = await db.collection('admins').doc(caller.uid).get();
    return adminDoc.exists;
  } catch {
    return false;
  }
}

async function requireMerchantCaller(
  req: Request,
  res: Response,
): Promise<{ caller: VerifiedBearerUser; db: Firestore; userDoc: DocumentData } | null> {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return null;
  const db = getAdminDb(res);
  if (!db) return null;
  try {
    const userSnap = await db.collection('users').doc(caller.uid).get();
    if (!userSnap.exists) {
      res.status(403).json({ error: 'Profil utilisateur introuvable.' });
      return null;
    }
    const userDoc = userSnap.data() || {};
    if (userDoc.role !== 'merchant') {
      res.status(403).json({
        error: 'L’abonnement Wave Business est réservé exclusivement aux comptes Commerçant.',
      });
      return null;
    }
    return { caller, db, userDoc };
  } catch (err) {
    console.error('requireMerchantCaller error:', err instanceof Error ? err.message : err);
    res.status(503).json({
      error: 'Accès serveur à Firestore indisponible (vérifiez les autorisations IAM du projet).',
    });
    return null;
  }
}

async function requireAdminCaller(
  req: Request,
  res: Response,
): Promise<{ caller: VerifiedBearerUser; db: Firestore } | null> {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return null;
  const db = getAdminDb(res);
  if (!db) return null;
  const allowed = await isAdminCaller(db, caller);
  if (!allowed) {
    res.status(403).json({ error: 'Accès réservé aux administrateurs SHOP CONNECT.' });
    return null;
  }
  return { caller, db };
}

const OWNERS_FILE = path.resolve(UPLOADS_DIR, '.owners.json');
let ownersWriteChain: Promise<void> = Promise.resolve();

async function loadUploadOwners(): Promise<Record<string, string>> {
  try {
    const raw = await fs.promises.readFile(OWNERS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') result[k] = v;
      }
      return result;
    }
  } catch {
    // Missing or unreadable metadata file
  }
  return {};
}

function mutateUploadOwners(mutator: (owners: Record<string, string>) => void): Promise<void> {
  const task = ownersWriteChain.then(async () => {
    const owners = await loadUploadOwners();
    mutator(owners);
    const tmp = `${OWNERS_FILE}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(owners), 'utf8');
    await fs.promises.rename(tmp, OWNERS_FILE);
  });
  ownersWriteChain = task.catch(() => undefined);
  return task;
}

function cleanEnvValue(raw?: string): string {
  return (raw || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeImgbbApiKey(raw?: string): string {
  let cleaned = cleanEnvValue(raw);
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const fromParam = parsed.searchParams.get('key');
      if (fromParam) cleaned = cleanEnvValue(fromParam);
    } catch {
      // ignore invalid URL
    }
  } else if (cleaned.toLowerCase().startsWith('key=')) {
    cleaned = cleanEnvValue(cleaned.slice(4));
  }
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    cleaned.length < 8 ||
    /\s/.test(cleaned) ||
    lower === 'undefined' ||
    lower === 'null' ||
    lower.includes('your_') ||
    lower.includes('votre_') ||
    lower.includes('placeholder')
  ) {
    return '';
  }
  return cleaned;
}

function getServerFreeStorageProvider(): 'supabase' | 'imgbb' | 'local' {
  const supaUrl = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const supaKey = cleanEnvValue(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  );
  if (supaUrl && supaKey) return 'supabase';

  const imgbbKey = normalizeImgbbApiKey(process.env.IMGBB_API_KEY || process.env.VITE_IMGBB_API_KEY);
  if (imgbbKey) return 'imgbb';

  return 'local';
}

function parseSafeSupabaseBaseUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function tryUploadToFreeCloudServer(
  filePath: string,
  filename: string,
  baseMime: string,
  mediaType: 'image' | 'video' | 'voice',
): Promise<{ url: string; provider: 'supabase' | 'imgbb' } | null> {
  const buffer = await fs.promises.readFile(filePath);

  // 1. Supabase Storage Free Tier (1 Go gratuit — photos, vidéos, audio)
  const rawSupaUrl = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const supaServiceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const supaKey = cleanEnvValue(
    supaServiceKey || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  );
  const supaBucket =
    cleanEnvValue(process.env.SUPABASE_STORAGE_BUCKET || process.env.VITE_SUPABASE_STORAGE_BUCKET) ||
    'shopconnect-media';
  const parsedSupa = rawSupaUrl ? parseSafeSupabaseBaseUrl(rawSupaUrl) : null;
  if (parsedSupa && supaKey) {
    const uploadToSupa = (bucketName: string) =>
      fetch(
        `https://${parsedSupa.host}/storage/v1/object/${encodeURIComponent(bucketName)}/${encodeURIComponent(filename)}`,
        {
          method: 'POST',
          headers: {
            apikey: supaKey,
            Authorization: `Bearer ${supaKey}`,
            'Content-Type': baseMime || 'application/octet-stream',
          },
          body: buffer,
        },
      );

    let resp = await uploadToSupa(supaBucket);
    if (!resp.ok && supaServiceKey && (resp.status === 400 || resp.status === 404)) {
      await fetch(`https://${parsedSupa.host}/storage/v1/bucket`, {
        method: 'POST',
        headers: {
          apikey: supaServiceKey,
          Authorization: `Bearer ${supaServiceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: supaBucket, name: supaBucket, public: true }),
      }).catch(() => undefined);
      resp = await uploadToSupa(supaBucket);
    }

    if (resp.ok) {
      return {
        url: `https://${parsedSupa.host}/storage/v1/object/public/${encodeURIComponent(supaBucket)}/${encodeURIComponent(filename)}`,
        provider: 'supabase',
      };
    }
    const errBody = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
    console.warn(`Supabase Storage fallback (${resp.status}):`, errBody.message || errBody.error || supaBucket);
  }

  // 2. ImgBB Free Tier (photos gratuites uniquement)
  const imgbbKey = normalizeImgbbApiKey(process.env.IMGBB_API_KEY || process.env.VITE_IMGBB_API_KEY);
  if (imgbbKey && mediaType === 'image') {
    const form = new FormData();
    form.append('image', buffer.toString('base64'));
    const resp = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbKey)}`, {
      method: 'POST',
      body: form,
    });
    const data = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      data?: { display_url?: string; url?: string };
      error?: { message?: string };
    };
    const finalUrl = data.data?.display_url || data.data?.url || '';
    if (resp.ok && data.success && finalUrl.startsWith('https://')) {
      return { url: finalUrl, provider: 'imgbb' };
    }
    console.warn(`ImgBB Storage fallback (${resp.status}):`, data.error?.message || resp.statusText);
  }

  return null;
}

app.get('/api/media/status', (_req: Request, res: Response) => {
  res.json({
    provider: getServerFreeStorageProvider(),
    maxBytes: MAX_UPLOAD_BYTES,
    free: true,
  });
});

app.post('/api/media/upload', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  upload.single('file')(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Fichier trop volumineux : la limite autorisée est de 15 Mo.' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors du téléversement' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier fourni' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, req.file.filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Chemin de fichier invalide' });
      return;
    }
    const baseMime = getBaseMime(req.file.mimetype);
    const mediaType = baseMime.startsWith('video/')
      ? 'video'
      : baseMime.startsWith('audio/')
        ? 'voice'
        : 'image';

    try {
      const cloudResult = await tryUploadToFreeCloudServer(resolved, req.file.filename, baseMime, mediaType);
      if (cloudResult) {
        await fs.promises.unlink(resolved).catch(() => undefined);
        res.json({
          url: cloudResult.url,
          mediaType,
          size: req.file.size,
          name: req.file.filename,
          provider: cloudResult.provider,
        });
        return;
      }
    } catch {
      // Fallback transparent vers le stockage disque gratuit local /uploads/
    }

    await mutateUploadOwners((owners) => {
      owners[req.file!.filename] = caller.uid;
    });

    res.json({
      url: `/uploads/${req.file.filename}`,
      mediaType,
      size: req.file.size,
      name: req.file.filename,
      provider: 'local',
    });
  });
});

const SAFE_UPLOAD_FILENAME = /^[0-9]+_[a-f0-9-]+\.(jpg|png|webp|mp4|webm|mov|3gp|m4v|ogv|mkv|ogg|m4a|mp3)$/i;

function inferStoredMediaType(filename: string): 'image' | 'video' | 'voice' {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mp4' || ext === '.webm' || ext === '.mov' || ext === '.3gp' || ext === '.m4v' || ext === '.ogv' || ext === '.mkv') {
    return 'video';
  }
  if (ext === '.ogg' || ext === '.m4a' || ext === '.mp3') {
    return 'voice';
  }
  return 'image';
}

app.get('/api/media/files', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  try {
    const isServerAdmin = caller.email === BOOTSTRAP_ADMIN_EMAIL;
    const [entries, owners] = await Promise.all([
      fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true }),
      loadUploadOwners(),
    ]);
    const files = await Promise.all(
      entries
        .filter(
          (e) =>
            e.isFile() &&
            SAFE_UPLOAD_FILENAME.test(e.name) &&
            (isServerAdmin || owners[e.name] === caller.uid),
        )
        .map(async (e) => {
          const stat = await fs.promises.stat(path.resolve(UPLOADS_DIR, e.name));
          return {
            name: e.name,
            url: `/uploads/${e.name}`,
            mediaType: inferStoredMediaType(e.name),
            size: stat.size,
            createdAt: stat.birthtime.toISOString(),
            mtimeMs: stat.mtimeMs,
          };
        }),
    );
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    res.json({
      files: files.slice(0, 60).map(({ mtimeMs: _mtime, ...rest }) => rest),
    });
  } catch {
    res.status(500).json({ error: 'Impossible de lister les fichiers stockés' });
  }
});

app.delete('/api/media/files/:filename', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  const filename = typeof req.params.filename === 'string' ? req.params.filename : '';
  if (!SAFE_UPLOAD_FILENAME.test(filename)) {
    res.status(400).json({ error: 'Nom de fichier invalide' });
    return;
  }
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Chemin de fichier invalide' });
    return;
  }

  const owners = await loadUploadOwners();
  const isServerAdmin = caller.email === BOOTSTRAP_ADMIN_EMAIL;
  if (!isServerAdmin && owners[filename] !== caller.uid) {
    res.status(403).json({ error: 'Vous ne pouvez supprimer que vos propres fichiers.' });
    return;
  }

  try {
    await fs.promises.unlink(target);
    await mutateUploadOwners((map) => {
      delete map[filename];
    });
    res.json({ ok: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      res.status(404).json({ error: 'Fichier introuvable' });
      return;
    }
    res.status(500).json({ error: 'Impossible de supprimer le fichier' });
  }
});

interface PaymentInitiateBody {
  orderId?: unknown;
  amount?: unknown;
  method?: unknown;
  phoneMasked?: unknown;
}

const VALID_METHODS = new Set(['wave', 'cod']);

app.post('/api/payments/initiate', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  const body = (req.body || {}) as PaymentInitiateBody;
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
  const method = typeof body.method === 'string' ? body.method : '';

  if (!orderId || orderId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(orderId)) {
    res.status(400).json({ error: 'Identifiant de commande invalide' });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
    res.status(400).json({ error: 'Montant invalide' });
    return;
  }
  if (!VALID_METHODS.has(method)) {
    res.status(400).json({ error: 'Moyen de paiement non pris en charge' });
    return;
  }

  const refPrefix = method === 'wave' ? 'WVB' : 'COD';

  const providerRef = `SC-${refPrefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  // Accept only masked mobile phone digits
  const rawPhoneDigits = typeof body.phoneMasked === 'string'
    ? body.phoneMasked.replace(/\D/g, '')
    : '';
  const localDigits = rawPhoneDigits.startsWith('00221') && rawPhoneDigits.length >= 12
    ? rawPhoneDigits.slice(5)
    : rawPhoneDigits.startsWith('221') && rawPhoneDigits.length >= 12
      ? rawPhoneDigits.slice(3)
      : rawPhoneDigits;
  const maskedPhone = localDigits.length >= 4
    ? `${localDigits.slice(0, 2)}***${localDigits.slice(-2)}`
    : '';
  const maskedAccount = method === 'cod'
    ? 'Paiement à la livraison'
    : (maskedPhone ? `Wave ${maskedPhone}` : 'Wave (numéro direct)');

  // Official Wave Business Checkout API when enabled by admin and WAVE_API_KEY is configured
  const launchSettings = adminDb
    ? await getLaunchSettings(adminDb)
    : { freeLaunchMode: true, wavePaymentsEnabled: false };
  if (method === 'wave' && launchSettings.wavePaymentsEnabled && process.env.WAVE_API_KEY) {
    try {
      const waveResp = await fetch('https://api.wave.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WAVE_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: String(Math.round(amount)),
          currency: 'XOF',
          client_reference: orderId,
          error_url: `${process.env.APP_URL || ''}/?payment=error&orderId=${orderId}`,
          success_url: `${process.env.APP_URL || ''}/?payment=success&orderId=${orderId}`,
        }),
      });
      if (waveResp.ok) {
        const waveData = (await waveResp.json()) as { id?: string; wave_launch_url?: string };
        let safeCheckoutUrl: string | null = null;
        if (typeof waveData.wave_launch_url === 'string') {
          try {
            const parsed = new URL(waveData.wave_launch_url);
            if (
              parsed.protocol === 'https:' &&
              (parsed.hostname === 'wave.com' || parsed.hostname.endsWith('.wave.com'))
            ) {
              safeCheckoutUrl = parsed.toString();
            }
          } catch {
            safeCheckoutUrl = null;
          }
        }
        res.json({
          mode: 'live',
          status: 'pending',
          providerRef: waveData.id || providerRef,
          sessionId: waveData.id || null,
          checkoutUrl: safeCheckoutUrl,
          maskedAccount,
        });
        return;
      }
    } catch {
      res.status(502).json({ error: 'Service de paiement Wave temporairement indisponible' });
      return;
    }
  }

  // Direct Wave transfer to merchant's Wave phone number (NEVER fakes a succeeded payment!)
  if (method === 'wave') {
    res.json({
      mode: 'direct',
      status: 'pending',
      providerRef,
      sessionId: null,
      checkoutUrl: null,
      maskedAccount,
    });
    return;
  }

  res.json({
    mode: 'cod',
    status: 'pending',
    providerRef,
    sessionId: null,
    checkoutUrl: null,
    maskedAccount,
  });
});

app.get('/api/payments/wave/status/:sessionId', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  const sessionId = typeof req.params.sessionId === 'string' ? req.params.sessionId.trim() : '';
  if (!sessionId || !/^[a-zA-Z0-9_-]{4,128}$/.test(sessionId)) {
    res.status(400).json({ error: 'Identifiant de session Wave invalide' });
    return;
  }

  if (!process.env.WAVE_API_KEY) {
    res.status(503).json({
      error: 'Vérification de paiement indisponible : clé serveur non configurée.',
    });
    return;
  }

  try {
    const resp = await fetch(`https://api.wave.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: {
        Authorization: `Bearer ${process.env.WAVE_API_KEY}`,
      },
    });
    if (!resp.ok) {
      res.status(502).json({ error: 'Impossible de vérifier le statut du paiement en ligne' });
      return;
    }
    const data = (await resp.json()) as {
      id?: string;
      payment_status?: string;
      checkout_status?: string;
    };
    res.json({
      mode: 'live',
      sessionId: data.id || sessionId,
      paymentStatus: data.payment_status || 'processing',
      checkoutStatus: data.checkout_status || 'open',
    });
  } catch {
    res.status(502).json({ error: 'Erreur réseau lors de la vérification du paiement' });
  }
});

// ============================================================
// WAVE BUSINESS MERCHANT SUBSCRIPTIONS & 7-DAY FREE TRIAL API
// ============================================================

app.post('/api/subscriptions/trial/start', async (req: Request, res: Response) => {
  const ctx = await requireMerchantCaller(req, res);
  if (!ctx) return;
  try {
    const priceXof = await getConfiguredSubscriptionPrice(ctx.db);
    const result = await ensureMerchantTrial(ctx.db, ctx.caller.uid, ctx.caller.email, priceXof);
    const synced = await syncMerchantExpiry(ctx.db, ctx.caller.uid, result.data);
    const summary = await buildMerchantSubscriptionSummary(ctx.db, ctx.caller.uid, synced);
    res.json({
      ...summary,
      trialCreated: result.trialCreated,
      trialBlockedByLedger: result.trialBlockedByLedger,
    });
  } catch (err) {
    console.error('trial/start error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Impossible d’initialiser la période d’essai gratuite.' });
  }
});

app.get('/api/subscriptions/me', async (req: Request, res: Response) => {
  const ctx = await requireMerchantCaller(req, res);
  if (!ctx) return;
  try {
    const priceXof = await getConfiguredSubscriptionPrice(ctx.db);
    const result = await ensureMerchantTrial(ctx.db, ctx.caller.uid, ctx.caller.email, priceXof);
    const synced = await syncMerchantExpiry(ctx.db, ctx.caller.uid, result.data);
    const summary = await buildMerchantSubscriptionSummary(ctx.db, ctx.caller.uid, synced);
    res.json(summary);
  } catch (err) {
    console.error('subscriptions/me error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Impossible de charger votre abonnement.' });
  }
});

app.get('/api/subscriptions/history', async (req: Request, res: Response) => {
  const ctx = await requireMerchantCaller(req, res);
  if (!ctx) return;
  try {
    let payments: ReturnType<typeof serializePaymentDoc>[] = [];
    try {
      const snap = await ctx.db
        .collection('subscriptionPayments')
        .where('merchantId', '==', ctx.caller.uid)
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get();
      payments = snap.docs.map((d) => serializePaymentDoc(d.id, d.data()));
    } catch {
      const snap = await ctx.db
        .collection('subscriptionPayments')
        .where('merchantId', '==', ctx.caller.uid)
        .limit(50)
        .get();
      payments = snap.docs
        .map((d) => serializePaymentDoc(d.id, d.data()))
        .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0));
    }
    res.json({ payments });
  } catch (err) {
    console.error('subscriptions/history error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Impossible de charger l’historique des paiements.' });
  }
});

app.post('/api/subscriptions/wave/checkout', async (req: Request, res: Response) => {
  const ctx = await requireMerchantCaller(req, res);
  if (!ctx) return;

  const launch = await getLaunchSettings(ctx.db);
  if (launch.freeLaunchMode || !launch.wavePaymentsEnabled) {
    res.status(403).json({
      error:
        'CHOP-CONNECT est en phase de lancement entièrement gratuite : aucun abonnement ni paiement Wave Business n’est requis.',
    });
    return;
  }

  const waveApiKey = cleanEnvValue(process.env.WAVE_API_KEY);
  if (!waveApiKey) {
    res.status(503).json({
      error: 'Paiement Wave Business temporairement indisponible : WAVE_API_KEY non configurée sur le serveur.',
    });
    return;
  }

  try {
    // Price is STRICTLY server-side (never read from req.body!)
    const priceXof = await getConfiguredSubscriptionPrice(ctx.db);
    await ensureMerchantTrial(ctx.db, ctx.caller.uid, ctx.caller.email, priceXof);

    const clientReference = `SUB-${ctx.caller.uid.slice(0, 8)}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const paymentId = `subpay_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const { successBase, errorBase } = getSubscriptionReturnUrls();
    const successUrl = `${successBase}${successBase.includes('?') ? '&' : '?'}ref=${encodeURIComponent(clientReference)}`;
    const errorUrl = `${errorBase}${errorBase.includes('?') ? '&' : '?'}ref=${encodeURIComponent(clientReference)}`;

    const waveResp = await fetch('https://api.wave.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${waveApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: String(priceXof),
        currency: CURRENCY_XOF,
        client_reference: clientReference,
        success_url: successUrl,
        error_url: errorUrl,
      }),
    });

    if (!waveResp.ok) {
      const errText = await waveResp.text().catch(() => '');
      console.error('Wave checkout error:', waveResp.status, errText.slice(0, 300));
      res.status(502).json({
        error: 'Wave Business n’a pas pu créer la session de paiement. Réessayez dans un instant.',
      });
      return;
    }

    const waveData = (await waveResp.json()) as {
      id?: string;
      wave_launch_url?: string;
    };
    if (!waveData.id || !waveData.wave_launch_url) {
      res.status(502).json({ error: 'Réponse Wave Business incomplète.' });
      return;
    }

    const nowTs = Timestamp.now();
    await ctx.db.collection('subscriptionPayments').doc(paymentId).set({
      id: paymentId,
      merchantId: ctx.caller.uid,
      amount: priceXof,
      currency: CURRENCY_XOF,
      provider: 'wave',
      waveSessionId: waveData.id,
      transactionId: null,
      clientReference,
      status: 'pending',
      paidAt: null,
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    res.json({
      paymentId,
      sessionId: waveData.id,
      clientReference,
      amount: priceXof,
      currency: CURRENCY_XOF,
      wave_launch_url: waveData.wave_launch_url,
    });
  } catch (err) {
    console.error('subscriptions/wave/checkout error:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'Erreur réseau lors de la connexion à Wave Business.' });
  }
});

app.post('/api/subscriptions/wave/verify', async (req: Request, res: Response) => {
  const ctx = await requireMerchantCaller(req, res);
  if (!ctx) return;

  const body = (req.body || {}) as { sessionId?: unknown; clientReference?: unknown };
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  const clientReference = typeof body.clientReference === 'string' ? body.clientReference.trim() : '';

  if (!sessionId && !clientReference) {
    res.status(400).json({ error: 'Identifiant de session ou référence de paiement manquant.' });
    return;
  }

  try {
    let targetPaymentRef = await findSubscriptionPaymentRef(ctx.db, {
      waveSessionId: sessionId || null,
      clientReference: clientReference || null,
    });
    if (!targetPaymentRef) {
      // Fallback: check caller's latest pending Wave payment
      const latestSnap = await ctx.db
        .collection('subscriptionPayments')
        .where('merchantId', '==', ctx.caller.uid)
        .limit(20)
        .get();
      const pending = latestSnap.docs
        .filter((d) => d.data()?.status === 'pending' && d.data()?.waveSessionId)
        .sort((a, b) => (toMillisSafe(b.data()?.createdAt) || 0) - (toMillisSafe(a.data()?.createdAt) || 0))[0];
      targetPaymentRef = pending ? pending.ref : null;
    }

    if (!targetPaymentRef) {
      res.status(404).json({ error: 'Aucune transaction d’abonnement correspondante trouvée.' });
      return;
    }

    const paymentSnap = await targetPaymentRef.get();
    const payment = paymentSnap.data() || {};
    if (payment.merchantId !== ctx.caller.uid) {
      res.status(403).json({ error: 'Vous ne pouvez vérifier que vos propres paiements.' });
      return;
    }

    if (payment.status === 'succeeded') {
      const subSnap = await ctx.db.collection('merchantSubscriptions').doc(ctx.caller.uid).get();
      const summary = await buildMerchantSubscriptionSummary(
        ctx.db,
        ctx.caller.uid,
        subSnap.exists ? (subSnap.data() || null) : null,
      );
      res.json({ verified: true, alreadyProcessed: true, ...summary });
      return;
    }

    const waveApiKey = cleanEnvValue(process.env.WAVE_API_KEY);
    if (!waveApiKey) {
      res.status(503).json({
        error: 'Vérification Wave Business indisponible : WAVE_API_KEY non configurée sur le serveur.',
      });
      return;
    }

    const waveSessionId = String(payment.waveSessionId || sessionId || '');
    if (!waveSessionId) {
      res.status(400).json({ error: 'Identifiant de session Wave introuvable pour ce paiement.' });
      return;
    }

    const waveResp = await fetch(
      `https://api.wave.com/v1/checkout/sessions/${encodeURIComponent(waveSessionId)}`,
      {
        headers: {
          Authorization: `Bearer ${waveApiKey}`,
        },
      },
    );
    if (!waveResp.ok) {
      res.status(502).json({ error: 'Impossible de vérifier la transaction auprès de Wave Business.' });
      return;
    }

    const sessionData = (await waveResp.json()) as WaveCheckoutSessionPayload;
    if (sessionData.payment_status !== 'succeeded') {
      const subSnap = await ctx.db.collection('merchantSubscriptions').doc(ctx.caller.uid).get();
      const summary = await buildMerchantSubscriptionSummary(
        ctx.db,
        ctx.caller.uid,
        subSnap.exists ? (subSnap.data() || null) : null,
      );
      res.json({
        verified: false,
        paymentStatus: sessionData.payment_status || 'processing',
        checkoutStatus: sessionData.checkout_status || 'open',
        ...summary,
      });
      return;
    }

    const activated = await activateSubscriptionFromVerifiedSession(ctx.db, sessionData, {
      source: 'verify',
      expectedMerchantId: ctx.caller.uid,
    });
    if (!activated.ok) {
      res.status(activated.statusCode).json({ error: activated.reason });
      return;
    }

    const summary = await buildMerchantSubscriptionSummary(ctx.db, ctx.caller.uid, activated.subscription);
    res.json({
      verified: true,
      alreadyProcessed: activated.alreadyProcessed,
      ...summary,
    });
  } catch (err) {
    console.error('subscriptions/wave/verify error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Erreur lors de la vérification du paiement Wave.' });
  }
});

// ============================================================
// ADMIN SUBSCRIPTION MANAGEMENT API
// ============================================================

app.get('/api/admin/firestore-check', async (req: Request, res: Response) => {
  const ctx = await requireAdminCaller(req, res);
  if (!ctx) return;

  const diagnosticRef = ctx.db.collection('system_diagnostics').doc();
  let success = false;
  try {
    await diagnosticRef.create({ diagnostic: true });
    const diagnosticSnap = await diagnosticRef.get();
    success = diagnosticSnap.exists;
  } catch {
    success = false;
  } finally {
    try {
      await diagnosticRef.delete();
    } catch {
      success = false;
    }
  }

  res.status(success ? 200 : 500).json({ success });
});

app.get('/api/admin/subscriptions', async (req: Request, res: Response) => {
  const ctx = await requireAdminCaller(req, res);
  if (!ctx) return;

  try {
    const [priceXof, subsSnap, usersSnap, shopsSnap, paymentsSnap, logsSnap] = await Promise.all([
      getConfiguredSubscriptionPrice(ctx.db),
      ctx.db.collection('merchantSubscriptions').limit(200).get(),
      ctx.db.collection('users').where('role', '==', 'merchant').limit(200).get(),
      ctx.db.collection('shops').limit(200).get(),
      ctx.db.collection('subscriptionPayments').limit(200).get(),
      ctx.db.collection('subscriptionAuditLogs').limit(100).get(),
    ]);

    const userMap = new Map<string, DocumentData>();
    usersSnap.docs.forEach((d) => userMap.set(d.id, d.data()));

    const shopMap = new Map<string, DocumentData>();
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
    const merchants = Array.from(allMerchantIds).map((merchantId) => {
      const user = userMap.get(merchantId);
      const shop = shopMap.get(merchantId);
      const subData = subMap.get(merchantId) || null;
      const access = buildAccessFromData(subData, nowMs);
      return {
        merchantId,
        displayName: String(user?.displayName || 'Commerçant'),
        email: String(user?.email || ''),
        phone: String(user?.phone || ''),
        shopId: shop ? String(shop.id || '') : null,
        shopName: shop ? String(shop.name || '') : null,
        shopActive: shop ? Boolean(shop.isActive) : false,
        subscription: serializeSubscriptionDoc(merchantId, subData),
        access,
      };
    });

    const payments = paymentsSnap.docs
      .map((d) => serializePaymentDoc(d.id, d.data()))
      .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0));

    const auditLogs = logsSnap.docs
      .map((d) => serializeAuditLogDoc(d.id, d.data()))
      .sort((a, b) => (toMillisSafe(b.createdAt) || 0) - (toMillisSafe(a.createdAt) || 0))
      .slice(0, 60);

    const kpis = {
      totalMerchants: merchants.length,
      activePaid: merchants.filter((m) => m.access.state === 'active').length,
      activeTrials: merchants.filter((m) => m.access.state === 'trial_active').length,
      expiredOrSuspended: merchants.filter((m) => !m.access.allowed).length,
      totalRevenueXof: payments
        .filter((p) => p.status === 'succeeded')
        .reduce((sum, p) => sum + p.amount, 0),
    };

    res.json({
      priceXof,
      currency: CURRENCY_XOF,
      durationDays: SUBSCRIPTION_DURATION_DAYS,
      trialDurationDays: TRIAL_DURATION_DAYS,
      waveConfigured: Boolean(cleanEnvValue(process.env.WAVE_API_KEY)),
      webhookConfigured: Boolean(cleanEnvValue(process.env.WAVE_WEBHOOK_SECRET)),
      kpis,
      merchants,
      payments: payments.slice(0, 100),
      auditLogs,
    });
  } catch (err) {
    console.error('admin/subscriptions error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Impossible de charger les abonnements.' });
  }
});

app.post('/api/admin/subscriptions/:merchantId/action', async (req: Request, res: Response) => {
  const ctx = await requireAdminCaller(req, res);
  if (!ctx) return;

  const merchantId = typeof req.params.merchantId === 'string' ? req.params.merchantId.trim() : '';
  const body = (req.body || {}) as { action?: unknown; note?: unknown };
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';

  if (!merchantId || !/^[a-zA-Z0-9_-]{4,128}$/.test(merchantId)) {
    res.status(400).json({ error: 'Identifiant commerçant invalide.' });
    return;
  }
  if (action !== 'activate' && action !== 'suspend' && action !== 'extend_30d') {
    res.status(400).json({ error: 'Action invalide (activate, suspend ou extend_30d).' });
    return;
  }

  try {
    const priceXof = await getConfiguredSubscriptionPrice(ctx.db);
    const subRef = ctx.db.collection('merchantSubscriptions').doc(merchantId);
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);

    const outcome = await ctx.db.runTransaction(async (tx) => {
      const snap = await tx.get(subRef);
      const existing = snap.exists ? (snap.data() || {}) : {};
      const previousStatus = String(existing.status || 'none');
      let nextStatus = previousStatus;
      let startAt = existing.startAt ?? nowTs;
      let expiresAt = existing.expiresAt ?? null;
      let nextPaymentAt = existing.nextPaymentAt ?? null;

      if (action === 'suspend') {
        nextStatus = 'suspended';
      } else {
        const window = computeSubscriptionWindow({
          existingStatus: action === 'extend_30d' ? previousStatus : 'expired',
          existingStartAtMs: toMillisSafe(existing.startAt),
          existingExpiresAtMs: toMillisSafe(existing.expiresAt),
          nowMs,
          durationDays: SUBSCRIPTION_DURATION_DAYS,
        });
        nextStatus = 'active';
        startAt = Timestamp.fromMillis(window.startAtMs);
        expiresAt = Timestamp.fromMillis(window.expiresAtMs);
        nextPaymentAt = expiresAt;
      }

      const nextDoc: DocumentData = {
        merchantId,
        status: nextStatus,
        amount: Number(existing.amount || priceXof),
        currency: CURRENCY_XOF,
        durationDays: SUBSCRIPTION_DURATION_DAYS,
        startAt,
        expiresAt,
        nextPaymentAt,
        lastPaymentId: existing.lastPaymentId ?? null,
        trialStatus: action === 'suspend' ? (existing.trialStatus || 'none') : (existing.hasUsedTrial ? 'converted' : 'none'),
        trialDurationDays: Number(existing.trialDurationDays || TRIAL_DURATION_DAYS),
        trialStartAt: existing.trialStartAt ?? null,
        trialEndAt: existing.trialEndAt ?? null,
        hasUsedTrial: Boolean(existing.hasUsedTrial),
        sentReminders: Array.isArray(existing.sentReminders) ? existing.sentReminders : [],
        createdAt: existing.createdAt ?? nowTs,
        updatedAt: nowTs,
      };
      tx.set(subRef, nextDoc, { merge: true });

      const logId = `sublog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      tx.set(ctx.db.collection('subscriptionAuditLogs').doc(logId), {
        id: logId,
        merchantId,
        adminId: ctx.caller.uid,
        adminEmail: ctx.caller.email,
        action,
        note: note || `Action administrateur : ${action}`,
        previousStatus,
        nextStatus,
        createdAt: nowTs,
      });

      const notifId = `notif_adminsub_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      tx.set(ctx.db.collection('notifications').doc(notifId), {
        id: notifId,
        recipientId: merchantId,
        senderId: ctx.caller.uid,
        title:
          action === 'suspend'
            ? 'Abonnement commerçant suspendu'
            : action === 'extend_30d'
              ? 'Abonnement prolongé de 30 jours'
              : 'Abonnement activé (30 jours)',
        body:
          action === 'suspend'
            ? `Votre abonnement a été suspendu par l'administration.${note ? ` Motif : ${note}` : ''}`
            : `Votre abonnement est actif jusqu'au ${new Date(toMillisSafe(expiresAt) || nowMs).toLocaleDateString('fr-FR')}.${note ? ` Note : ${note}` : ''}`,
        type: 'system',
        linkTab: 'profil',
        read: false,
        createdAt: nowTs,
      });

      return nextDoc;
    });

    await setMerchantShopsActive(ctx.db, merchantId, action !== 'suspend');

    res.json({
      ok: true,
      subscription: serializeSubscriptionDoc(merchantId, outcome),
      access: buildAccessFromData(outcome),
    });
  } catch (err) {
    console.error('admin/subscriptions action error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Impossible d’exécuter cette action administrateur.' });
  }
});

app.post('/api/admin/subscriptions/price', async (req: Request, res: Response) => {
  const ctx = await requireAdminCaller(req, res);
  if (!ctx) return;

  const body = (req.body || {}) as { amountXof?: unknown; note?: unknown };
  const amountNum = Number(body.amountXof);
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
  if (!Number.isFinite(amountNum) || amountNum < 100 || amountNum > 1_000_000) {
    res.status(400).json({ error: 'Le tarif doit être compris entre 100 et 1 000 000 FCFA.' });
    return;
  }
  const nextPrice = Math.round(amountNum);

  try {
    const previousPrice = await getConfiguredSubscriptionPrice(ctx.db);
    const nowTs = Timestamp.now();
    await ctx.db.collection('platformSettings').doc('global').set(
      {
        subscriptionAmountXof: nextPrice,
        updatedBy: ctx.caller.uid,
        updatedAt: nowTs,
      },
      { merge: true },
    );

    const logId = `sublog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await ctx.db.collection('subscriptionAuditLogs').doc(logId).set({
      id: logId,
      merchantId: 'global',
      adminId: ctx.caller.uid,
      adminEmail: ctx.caller.email,
      action: 'price_change',
      note: note || `Tarif futur mis à jour : ${previousPrice} → ${nextPrice} XOF`,
      previousPriceXof: previousPrice,
      nextPriceXof: nextPrice,
      createdAt: nowTs,
    });

    res.json({ ok: true, priceXof: nextPrice, previousPriceXof: previousPrice });
  } catch (err) {
    console.error('admin/subscriptions/price error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Impossible de mettre à jour le tarif d’abonnement.' });
  }
});

// ============================================================
// SCHEDULED EXPIRATION & IDEMPOTENT REMINDERS (J-7, J-3, J-0)
// ============================================================

async function runSubscriptionRemindersAndExpiry() {
  if (!adminDb) return;
  const launch = await getLaunchSettings(adminDb);
  if (launch.freeLaunchMode) {
    return;
  }
  try {
    const snap = await adminDb.collection('merchantSubscriptions').limit(500).get();
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);

    for (const docSnap of snap.docs) {
      const merchantId = docSnap.id;
      const rawData = docSnap.data();
      const data = await syncMerchantExpiry(adminDb, merchantId, rawData);
      const access = buildAccessFromData(data, nowMs);
      if (!access.expiresAtMs) continue;
      if (data.status === 'suspended') continue;

      const isTrial = data.status !== 'active' && (data.trialStatus === 'active' || data.trialStatus === 'expired');
      const periodKey = `${isTrial ? 'trial' : 'sub'}_${Math.floor(access.expiresAtMs / 1000)}`;
      const sentReminders = Array.isArray(data.sentReminders) ? [...(data.sentReminders as string[])] : [];
      const due = getDueReminderThresholds({
        expiresAtMs: access.expiresAtMs,
        nowMs,
        sentReminders,
        periodKey,
      });

      if (due.length === 0) continue;

      for (const threshold of due) {
        const key = `${periodKey}:d${threshold}`;
        sentReminders.push(key);
        const notifId = `notif_rem_${merchantId.slice(0, 8)}_${threshold}_${crypto.randomBytes(3).toString('hex')}`;
        const title =
          threshold === 0
            ? (isTrial ? 'Votre période d’essai gratuite est terminée' : 'Votre abonnement a expiré')
            : threshold === 3
              ? (isTrial ? 'Plus que 3 jours d’essai gratuit' : 'Abonnement expire dans 3 jours')
              : (isTrial ? 'Plus que 7 jours d’essai gratuit' : 'Abonnement expire dans 7 jours');
        const body =
          threshold === 0
            ? 'Votre boutique est temporairement masquée. Rendez-vous dans Profil → Mon abonnement pour activer ou renouveler (5 000 FCFA / 30 jours).'
            : `Renouvelez votre abonnement dans Profil → Mon abonnement avant le ${new Date(access.expiresAtMs).toLocaleDateString('fr-FR')} pour garder votre boutique active.`;

        await adminDb.collection('notifications').doc(notifId).set({
          id: notifId,
          recipientId: merchantId,
          title,
          body,
          type: 'system',
          linkTab: 'profil',
          read: false,
          createdAt: nowTs,
        });
      }

      await docSnap.ref.update({
        sentReminders: sentReminders.slice(-40),
        updatedAt: nowTs,
      });
    }
  } catch (err) {
    // Non-fatal in preview when IAM role is not yet granted
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('PERMISSION_DENIED') && !msg.includes('Could not load the default credentials')) {
      console.warn('Subscription reminder worker:', msg);
    }
  }
}

const server = http.createServer(app);

// Real-time WebSocket signaling server for calls, presence & live messaging alerts
const wss = new WebSocketServer({ server, path: '/ws' });
const connectedUsers = new Map<string, Set<WebSocket>>();

interface WsPayload {
  type: string;
  token?: string;
  targetUserId?: string;
  displayName?: string;
  conversationId?: string;
  callMode?: 'audio' | 'video';
  sdp?: unknown;
  candidate?: unknown;
  text?: string;
}

function sendToUser(userId: string, payload: unknown) {
  const sockets = connectedUsers.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const sock of sockets) {
    if (sock.readyState === sock.OPEN) {
      sock.send(serialized);
    }
  }
}

function broadcastOnlineUsers() {
  const onlineIds = Array.from(connectedUsers.keys());
  const msg = JSON.stringify({ type: 'presence:list', onlineUserIds: onlineIds });
  for (const sockets of connectedUsers.values()) {
    for (const sock of sockets) {
      if (sock.readyState === sock.OPEN) {
        sock.send(msg);
      }
    }
  }
}

wss.on('connection', (ws) => {
  let boundUserId: string | null = null;
  let closed = false;

  ws.on('message', async (raw) => {
    try {
      const data = JSON.parse(String(raw)) as WsPayload;
      if (data.type === 'auth') {
        const token = typeof data.token === 'string' ? data.token.trim() : '';
        if (!token || token.length > 8192 || !firebaseAdminApp) {
          return;
        }
        try {
          const decoded = await getAuth(firebaseAdminApp).verifyIdToken(token);
          if (closed || ws.readyState !== ws.OPEN) return;
          if (boundUserId && boundUserId !== decoded.uid && connectedUsers.has(boundUserId)) {
            const oldSet = connectedUsers.get(boundUserId)!;
            oldSet.delete(ws);
            if (oldSet.size === 0) connectedUsers.delete(boundUserId);
          }
          boundUserId = decoded.uid;
          if (!connectedUsers.has(boundUserId)) {
            connectedUsers.set(boundUserId, new Set());
          }
          connectedUsers.get(boundUserId)!.add(ws);
          broadcastOnlineUsers();
        } catch {
          // Invalid token: keep socket unauthenticated
        }
        return;
      }

      if (!boundUserId) return;

      if (
        (data.type === 'call:offer' ||
          data.type === 'call:answer' ||
          data.type === 'call:ice' ||
          data.type === 'call:hangup' ||
          data.type === 'call:reject' ||
          data.type === 'chat:typing' ||
          data.type === 'chat:notify') &&
        typeof data.targetUserId === 'string'
      ) {
        sendToUser(data.targetUserId, {
          ...data,
          fromUserId: boundUserId,
        });
      }
    } catch {
      // Ignore malformed JSON payloads
    }
  });

  ws.on('close', () => {
    closed = true;
    if (boundUserId && connectedUsers.has(boundUserId)) {
      const set = connectedUsers.get(boundUserId)!;
      set.delete(ws);
      if (set.size === 0) {
        connectedUsers.delete(boundUserId);
      }
      broadcastOnlineUsers();
    }
  });
});

const VIDEO_COOLDOWN_MS = 24 * 60 * 60 * 1000;

async function readLastVideoPublishedMs(db: Firestore, uid: string): Promise<number | null> {
  let latestMs: number | null = null;
  try {
    const userSnap = await db.collection('users').doc(uid).get();
    const raw = userSnap.data()?.lastVideoPublishedAt;
    if (raw instanceof Timestamp) {
      latestMs = raw.toMillis();
    } else if (typeof raw?.toMillis === 'function') {
      latestMs = raw.toMillis();
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      latestMs = raw;
    }
  } catch {
    // ignore and check products
  }
  try {
    const prodSnap = await db
      .collection('products')
      .where('ownerId', '==', uid)
      .where('mediaType', '==', 'video')
      .limit(20)
      .get();
    for (const d of prodSnap.docs) {
      const created = d.data()?.createdAt;
      let ms: number | null = null;
      if (created instanceof Timestamp) {
        ms = created.toMillis();
      } else if (typeof created?.toMillis === 'function') {
        ms = created.toMillis();
      }
      if (ms !== null && (latestMs === null || ms > latestMs)) {
        latestMs = ms;
      }
    }
  } catch {
    // ignore missing composite index
  }
  return latestMs;
}

app.get('/api/publish/video-status', async (req: Request, res: Response) => {
  const caller = await requireFirebaseUser(req, res);
  if (!caller) return;
  const db = getAdminDb(res);
  if (!db) return;
  const admin = await isAdminCaller(db, caller);
  if (admin) {
    res.json({ canPublish: true, lastPublishedAtMs: null, nextAllowedAtMs: null });
    return;
  }
  const lastPublishedAtMs = await readLastVideoPublishedMs(db, caller.uid);
  const now = Date.now();
  const nextAllowedAtMs = lastPublishedAtMs ? lastPublishedAtMs + VIDEO_COOLDOWN_MS : null;
  const canPublish = !nextAllowedAtMs || now >= nextAllowedAtMs;
  res.json({
    canPublish,
    lastPublishedAtMs,
    nextAllowedAtMs: canPublish ? null : nextAllowedAtMs,
  });
});

app.post('/api/publish/video-gate', async (req: Request, res: Response) => {
  const caller = await requireFirebaseUser(req, res);
  if (!caller) return;
  const db = getAdminDb(res);
  if (!db) return;
  const admin = await isAdminCaller(db, caller);
  if (admin) {
    res.json({ allowed: true });
    return;
  }
  const lastPublishedAtMs = await readLastVideoPublishedMs(db, caller.uid);
  const now = Date.now();
  if (lastPublishedAtMs && now < lastPublishedAtMs + VIDEO_COOLDOWN_MS) {
    const nextAllowedAtMs = lastPublishedAtMs + VIDEO_COOLDOWN_MS;
    const formatted = new Date(nextAllowedAtMs).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    res.status(429).json({
      allowed: false,
      error: `Limite atteinte : 1 vidéo par compte toutes les 24 heures. Prochaine publication autorisée le ${formatted}.`,
      nextAllowedAtMs,
    });
    return;
  }
  res.json({ allowed: true });
});

interface GeocodeReverseResult {
  country: string;
  region: string;
  department: string;
  commune: string;
  quartier: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
}

const geocodeCache = new Map<string, { data: GeocodeReverseResult; ts: number }>();
const GEOCODE_CACHE_TTL_MS = 60 * 60 * 1000;
const GEOCODE_CACHE_MAX = 500;

function pickFirstString(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim()) {
      return val.trim().slice(0, 80);
    }
  }
  return '';
}

app.get('/api/geocode/reverse', async (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({ error: 'Coordonnées GPS invalides.' });
    return;
  }

  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < GEOCODE_CACHE_TTL_MS) {
    res.json({ ...cached.data, lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', lat.toFixed(6));
    url.searchParams.set('lon', lng.toFixed(6));
    url.searchParams.set('zoom', '18');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'fr');

    const resp = await fetch(url.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CHOP-CONNECT/1.0 (+https://pfall4397-hash.github.io/CHOP-CONNECT)',
      },
    });
    if (!resp.ok) {
      res.status(502).json({ error: 'Service de géocodage temporairement indisponible.' });
      return;
    }
    const payload = (await resp.json()) as {
      display_name?: unknown;
      address?: Record<string, unknown>;
    };
    const addr = payload && typeof payload.address === 'object' && payload.address ? payload.address : {};
    const country = pickFirstString(addr, ['country']);
    const region = pickFirstString(addr, ['state', 'region', 'province']);
    const department = pickFirstString(addr, ['county', 'state_district', 'district']);
    const commune = pickFirstString(addr, ['city', 'town', 'municipality', 'city_district', 'village']);
    const quartier = pickFirstString(addr, ['suburb', 'neighbourhood', 'quarter', 'hamlet', 'residential']);
    const city = commune || region || '';
    const displayName = typeof payload.display_name === 'string' ? payload.display_name.trim().slice(0, 200) : '';

    const result: GeocodeReverseResult = {
      country,
      region,
      department,
      commune,
      quartier,
      city,
      address: displayName,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    };

    if (geocodeCache.size >= GEOCODE_CACHE_MAX) {
      const oldestKey = geocodeCache.keys().next().value;
      if (oldestKey) geocodeCache.delete(oldestKey);
    }
    geocodeCache.set(cacheKey, { data: result, ts: Date.now() });
    res.json(result);
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(isAbort ? 504 : 502).json({
      error: isAbort
        ? 'Délai dépassé lors de l’identification de l’adresse.'
        : 'Impossible d’identifier l’adresse pour le moment.',
    });
  } finally {
    clearTimeout(timeoutId);
  }
});

async function startServer() {
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Route API introuvable' });
  });
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      plugins: [
        {
          name: 'disable-vite-client-ws-when-hmr-off',
          apply: 'serve',
          enforce: 'post',
          transform(code, id) {
            if (!id.includes('vite/dist/client/client.mjs')) {
              return null;
            }
            const next = code.replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket disabled in server middleware mode */'
            );
            return next === code ? null : { code: next, map: null };
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    const distAssetsDir = path.resolve(distDir, 'assets');
    app.use(express.static(distDir));
    app.use(/^\/[0-9]+\/assets/, express.static(distAssetsDir));
    app.use(/^\/[0-9]+/, express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (/\.(js|mjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|mp4|webm)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      const indexFile = path.resolve(distDir, 'index.html');
      if (!fs.existsSync(indexFile)) {
        res.status(503).send('Build frontend introuvable. Exécutez npm run build.');
        return;
      }
      res.sendFile(indexFile);
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SHOP CONNECT server listening on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      void runSubscriptionRemindersAndExpiry();
    }, 15_000);
    const interval = setInterval(() => {
      void runSubscriptionRemindersAndExpiry();
    }, 6 * 60 * 60 * 1000);
    if (typeof interval.unref === 'function') {
      interval.unref();
    }
  });
}

startServer();
