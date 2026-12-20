import crypto from 'node:crypto';

export const DEFAULT_SUBSCRIPTION_AMOUNT_XOF = 5000;
export const SUBSCRIPTION_DURATION_DAYS = 30;
export const TRIAL_DURATION_DAYS = 7;
export const CURRENCY_XOF = 'XOF';
export const DAY_MS = 24 * 60 * 60 * 1000;

export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'suspended';
export type TrialStatus = 'active' | 'expired' | 'converted' | 'none';

export type MerchantAccessState =
  | 'active'
  | 'trial_active'
  | 'trial_expired'
  | 'expired'
  | 'suspended'
  | 'none';

export interface SubscriptionSnapshotLike {
  status?: string | null;
  expiresAtMs?: number | null;
  startAtMs?: number | null;
  trialStatus?: string | null;
  trialStartAtMs?: number | null;
  trialEndAtMs?: number | null;
  hasUsedTrial?: boolean;
}

export interface MerchantAccessEvaluation {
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

export function computeTrialWindow(nowMs: number, durationDays = TRIAL_DURATION_DAYS) {
  return {
    trialStatus: 'active' as const,
    trialDurationDays: durationDays,
    trialStartAtMs: nowMs,
    trialEndAtMs: nowMs + durationDays * DAY_MS,
    hasUsedTrial: true,
  };
}

export function computeSubscriptionWindow(params: {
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
      extendedFromExisting: true,
    };
  }

  return {
    startAtMs: params.nowMs,
    expiresAtMs: params.nowMs + durationMs,
    nextPaymentAtMs: params.nowMs + durationMs,
    durationDays,
    extendedFromExisting: false,
  };
}

export function evaluateMerchantAccess(
  sub: SubscriptionSnapshotLike | null | undefined,
  nowMs = Date.now(),
): MerchantAccessEvaluation {
  if (!sub) {
    return { allowed: false, state: 'none', daysRemaining: 0, isTrial: false, expiresAtMs: null };
  }

  if (sub.status === 'suspended') {
    return {
      allowed: false,
      state: 'suspended',
      daysRemaining: 0,
      isTrial: false,
      expiresAtMs: sub.expiresAtMs ?? sub.trialEndAtMs ?? null,
    };
  }

  if (sub.status === 'active' && typeof sub.expiresAtMs === 'number' && sub.expiresAtMs > nowMs) {
    const daysRemaining = Math.max(1, Math.ceil((sub.expiresAtMs - nowMs) / DAY_MS));
    return {
      allowed: true,
      state: 'active',
      daysRemaining,
      isTrial: false,
      expiresAtMs: sub.expiresAtMs,
    };
  }

  if (sub.trialStatus === 'active' && typeof sub.trialEndAtMs === 'number' && sub.trialEndAtMs > nowMs) {
    const daysRemaining = Math.max(1, Math.ceil((sub.trialEndAtMs - nowMs) / DAY_MS));
    return {
      allowed: true,
      state: 'trial_active',
      daysRemaining,
      isTrial: true,
      expiresAtMs: sub.trialEndAtMs,
    };
  }

  if (sub.status === 'active' || sub.status === 'expired') {
    return {
      allowed: false,
      state: 'expired',
      daysRemaining: 0,
      isTrial: false,
      expiresAtMs: sub.expiresAtMs ?? null,
    };
  }

  if (sub.trialStatus === 'active' || sub.trialStatus === 'expired' || sub.hasUsedTrial) {
    return {
      allowed: false,
      state: 'trial_expired',
      daysRemaining: 0,
      isTrial: true,
      expiresAtMs: sub.trialEndAtMs ?? null,
    };
  }

  return { allowed: false, state: 'none', daysRemaining: 0, isTrial: false, expiresAtMs: null };
}

export function hashTrialIdentity(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  return crypto.createHash('sha256').update(`shopconnect_trial_v1:${normalized}`).digest('hex');
}

export function computeWaveSignature(rawBody: Buffer | string, timestampSec: string, secret: string): string {
  const payload = Buffer.isBuffer(rawBody)
    ? Buffer.concat([Buffer.from(`${timestampSec}.`, 'utf8'), rawBody])
    : Buffer.from(`${timestampSec}.${rawBody}`, 'utf8');
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyWaveWebhookSignature(params: {
  rawBody: Buffer | string;
  signatureHeader?: string | null;
  webhookSecret?: string | null;
  nowSec?: number;
  maxSkewSec?: number;
}): { ok: boolean; reason?: string; timestamp?: number } {
  const secret = (params.webhookSecret || '').trim();
  if (!secret) {
    return { ok: false, reason: 'WAVE_WEBHOOK_SECRET non configuré' };
  }
  const header = (params.signatureHeader || '').trim();
  if (!header) {
    return { ok: false, reason: 'En-tête Wave-Signature manquant' };
  }

  const parts = header.split(',').map((p) => p.trim()).filter(Boolean);
  let timestampStr = '';
  const candidateSigs: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') timestampStr = val;
    if (key === 'v1' && val) candidateSigs.push(val.toLowerCase());
  }

  if (!timestampStr || !/^\d{9,13}$/.test(timestampStr) || candidateSigs.length === 0) {
    return { ok: false, reason: 'Format Wave-Signature invalide' };
  }

  const timestamp = Number(timestampStr);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const maxSkewSec = params.maxSkewSec ?? 300;

  if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > maxSkewSec) {
    return { ok: false, reason: 'Signature expirée (horodatage hors fenêtre autorisée)' };
  }

  const expectedHex = computeWaveSignature(params.rawBody, timestampStr, secret).toLowerCase();
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  for (const candHex of candidateSigs) {
    if (!/^[a-f0-9]+$/.test(candHex) || candHex.length !== expectedHex.length) {
      continue;
    }
    const candBuf = Buffer.from(candHex, 'hex');
    if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) {
      return { ok: true, timestamp };
    }
  }

  return { ok: false, reason: 'Signature Wave invalide' };
}

export interface WaveCheckoutSessionPayload {
  id?: string;
  amount?: string | number;
  currency?: string;
  client_reference?: string;
  payment_status?: string;
  checkout_status?: string;
  transaction_id?: string;
}

export function validateWaveSessionActivation(params: {
  session: WaveCheckoutSessionPayload;
  expectedRef: string;
  expectedAmount: number;
  expectedCurrency?: string;
}): { ok: boolean; reason?: string } {
  const { session, expectedRef, expectedAmount } = params;
  const expectedCurrency = params.expectedCurrency || CURRENCY_XOF;

  if (!session.id || typeof session.id !== 'string' || !session.id.trim()) {
    return { ok: false, reason: 'Identifiant de session Wave manquant' };
  }
  if (!session.client_reference || session.client_reference !== expectedRef) {
    return { ok: false, reason: 'Référence de paiement incompatible' };
  }
  const amountNum = typeof session.amount === 'number' ? session.amount : Number(session.amount);
  if (!Number.isFinite(amountNum) || Math.round(amountNum) !== Math.round(expectedAmount)) {
    return { ok: false, reason: `Montant invalide (attendu : ${expectedAmount} ${expectedCurrency})` };
  }
  if ((session.currency || '').toUpperCase() !== expectedCurrency.toUpperCase()) {
    return { ok: false, reason: `Devise invalide (attendue : ${expectedCurrency})` };
  }
  if (session.payment_status !== 'succeeded') {
    return { ok: false, reason: `Paiement non confirmé (statut : ${session.payment_status || 'inconnu'})` };
  }
  return { ok: true };
}

export type ReminderThreshold = 7 | 3 | 0;

export function getDueReminderThresholds(params: {
  expiresAtMs: number;
  nowMs: number;
  sentReminders?: string[];
  periodKey: string;
}): ReminderThreshold[] {
  const sent = new Set(params.sentReminders || []);
  const diffDays = (params.expiresAtMs - params.nowMs) / DAY_MS;
  const due: ReminderThreshold[] = [];

  if (diffDays <= 0) {
    const key = `${params.periodKey}:d0`;
    if (!sent.has(key)) due.push(0);
  } else if (diffDays <= 3) {
    const key = `${params.periodKey}:d3`;
    if (!sent.has(key)) due.push(3);
  } else if (diffDays <= 7) {
    const key = `${params.periodKey}:d7`;
    if (!sent.has(key)) due.push(7);
  }
  return due;
}
