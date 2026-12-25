import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DAY_MS,
  DEFAULT_SUBSCRIPTION_AMOUNT_XOF,
  SUBSCRIPTION_DURATION_DAYS,
  TRIAL_DURATION_DAYS,
  computeSubscriptionWindow,
  computeTrialWindow,
  computeWaveSignature,
  evaluateMerchantAccess,
  getDueReminderThresholds,
  hashTrialIdentity,
  validateWaveSessionActivation,
  verifyWaveWebhookSignature,
} from '../src/utils/subscription.ts';

const ROOT = process.cwd();
const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const draftRulesPath = path.join(ROOT, 'DRAFT_firestore.rules');
const draftRulesSrc = fs.existsSync(draftRulesPath) ? fs.readFileSync(draftRulesPath, 'utf8') : rulesSrc;
const subViewSrc = fs.readFileSync(path.join(ROOT, 'src/components/SubscriptionView.tsx'), 'utf8');
const subClientSrc = fs.readFileSync(path.join(ROOT, 'src/utils/subscriptionClient.ts'), 'utf8');

test('1. Nouveau commerçant : essai gratuit exactement 7 jours', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const trial = computeTrialWindow(now, TRIAL_DURATION_DAYS);
  assert.equal(trial.trialStatus, 'active');
  assert.equal(trial.trialDurationDays, 7);
  assert.equal(trial.hasUsedTrial, true);
  assert.equal(trial.trialEndAtMs - trial.trialStartAtMs, 7 * DAY_MS);

  const access = evaluateMerchantAccess(
    {
      status: 'pending',
      trialStatus: trial.trialStatus,
      trialStartAtMs: trial.trialStartAtMs,
      trialEndAtMs: trial.trialEndAtMs,
      hasUsedTrial: true,
    },
    now + 2 * DAY_MS,
  );
  assert.equal(access.allowed, true);
  assert.equal(access.state, 'trial_active');
  assert.equal(access.isTrial, true);
  assert.equal(access.daysRemaining, 5);
});

test('2. Essai gratuit expiré : accès bloqué et état trial_expired', () => {
  const start = Date.UTC(2026, 0, 1, 0, 0, 0);
  const end = start + 7 * DAY_MS;
  const access = evaluateMerchantAccess(
    {
      status: 'pending',
      trialStatus: 'active',
      trialStartAtMs: start,
      trialEndAtMs: end,
      hasUsedTrial: true,
    },
    end + 1000,
  );
  assert.equal(access.allowed, false);
  assert.equal(access.state, 'trial_expired');
  assert.equal(access.daysRemaining, 0);
});

test('3. Anti-réinitialisation de l’essai : hash SHA-256 déterministe et normalisé', () => {
  const h1 = hashTrialIdentity('email:Marchand@Shop.SN');
  const h2 = hashTrialIdentity('  email:marchand@shop.sn  ');
  const h3 = hashTrialIdentity('email:autre@shop.sn');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(h1.length, 64);
  assert.match(rulesSrc, /match \/merchantTrials\/\{identityHash\}[\s\S]*allow read: if false;/);
  assert.match(rulesSrc, /match \/merchantTrials\/\{identityHash\}[\s\S]*allow update, delete: if false;/);
});

test('4. Activation initiale : exactement 30 jours à partir de la confirmation', () => {
  const now = Date.UTC(2026, 1, 10, 10, 0, 0);
  const win = computeSubscriptionWindow({
    existingStatus: 'pending',
    existingExpiresAtMs: null,
    nowMs: now,
    durationDays: SUBSCRIPTION_DURATION_DAYS,
  });
  assert.equal(win.extendedFromExisting, false);
  assert.equal(win.startAtMs, now);
  assert.equal(win.expiresAtMs, now + 30 * DAY_MS);
  assert.equal(win.nextPaymentAtMs, win.expiresAtMs);
});

test('5. Renouvellement avant expiration : prolonge à partir de l’ancienne date expiresAt', () => {
  const oldStart = Date.UTC(2026, 1, 1, 0, 0, 0);
  const oldExpires = oldStart + 30 * DAY_MS;
  const renewNow = oldExpires - 5 * DAY_MS;
  const win = computeSubscriptionWindow({
    existingStatus: 'active',
    existingStartAtMs: oldStart,
    existingExpiresAtMs: oldExpires,
    nowMs: renewNow,
    durationDays: 30,
  });
  assert.equal(win.extendedFromExisting, true);
  assert.equal(win.startAtMs, oldStart);
  assert.equal(win.expiresAtMs, oldExpires + 30 * DAY_MS);
});

test('6. Renouvellement après expiration : redémarre 30 jours à partir de maintenant', () => {
  const oldExpires = Date.UTC(2026, 1, 1, 0, 0, 0);
  const renewNow = oldExpires + 10 * DAY_MS;
  const win = computeSubscriptionWindow({
    existingStatus: 'expired',
    existingStartAtMs: oldExpires - 30 * DAY_MS,
    existingExpiresAtMs: oldExpires,
    nowMs: renewNow,
    durationDays: 30,
  });
  assert.equal(win.extendedFromExisting, false);
  assert.equal(win.startAtMs, renewNow);
  assert.equal(win.expiresAtMs, renewNow + 30 * DAY_MS);
});

test('7. Signature Webhook Wave valide (HMAC-SHA256 sur corps brut)', () => {
  const secret = 'whsec_test_secret_123456';
  const rawBody = Buffer.from(JSON.stringify({ type: 'checkout.session.completed', data: { id: 'cos_123' } }));
  const nowSec = 1_760_000_000;
  const sig = computeWaveSignature(rawBody, String(nowSec), secret);
  const header = `t=${nowSec},v1=${sig}`;
  const res = verifyWaveWebhookSignature({
    rawBody,
    signatureHeader: header,
    webhookSecret: secret,
    nowSec,
    maxSkewSec: 300,
  });
  assert.equal(res.ok, true);
});

test('8. Signature Webhook Wave invalide ou corps altéré rejeté', () => {
  const secret = 'whsec_test_secret_123456';
  const rawBody = Buffer.from('{"type":"checkout.session.completed","amount":"5000"}');
  const tampered = Buffer.from('{"type":"checkout.session.completed","amount":"100"}');
  const nowSec = 1_760_000_000;
  const sig = computeWaveSignature(rawBody, String(nowSec), secret);
  const res = verifyWaveWebhookSignature({
    rawBody: tampered,
    signatureHeader: `t=${nowSec},v1=${sig}`,
    webhookSecret: secret,
    nowSec,
  });
  assert.equal(res.ok, false);
});

test('9. Rejeu webhook (horodatage expiré) rejeté', () => {
  const secret = 'whsec_test_secret_123456';
  const rawBody = Buffer.from('{"type":"checkout.session.completed"}');
  const oldTs = 1_760_000_000;
  const sig = computeWaveSignature(rawBody, String(oldTs), secret);
  const res = verifyWaveWebhookSignature({
    rawBody,
    signatureHeader: `t=${oldTs},v1=${sig}`,
    webhookSecret: secret,
    nowSec: oldTs + 301,
    maxSkewSec: 300,
  });
  assert.equal(res.ok, false);
});

test('10. Validation session Wave : rejette mauvais montant, mauvaise devise, mauvaise réf ou statut != succeeded', () => {
  const base = {
    id: 'cos_abc123',
    amount: String(DEFAULT_SUBSCRIPTION_AMOUNT_XOF),
    currency: 'XOF',
    client_reference: 'SUB-TEST-001',
    payment_status: 'succeeded',
  };
  assert.equal(validateWaveSessionActivation({ session: base, expectedRef: 'SUB-TEST-001', expectedAmount: 5000 }).ok, true);
  assert.equal(validateWaveSessionActivation({ session: { ...base, amount: '4999' }, expectedRef: 'SUB-TEST-001', expectedAmount: 5000 }).ok, false);
  assert.equal(validateWaveSessionActivation({ session: { ...base, currency: 'EUR' }, expectedRef: 'SUB-TEST-001', expectedAmount: 5000 }).ok, false);
  assert.equal(validateWaveSessionActivation({ session: { ...base, client_reference: 'SUB-OTHER' }, expectedRef: 'SUB-TEST-001', expectedAmount: 5000 }).ok, false);
  assert.equal(validateWaveSessionActivation({ session: { ...base, payment_status: 'processing' }, expectedRef: 'SUB-TEST-001', expectedAmount: 5000 }).ok, false);
});

test('11. Compte suspendu bloqué même si date expiresAt future', () => {
  const now = Date.UTC(2026, 2, 1, 0, 0, 0);
  const access = evaluateMerchantAccess(
    {
      status: 'suspended',
      expiresAtMs: now + 20 * DAY_MS,
      trialStatus: 'converted',
    },
    now,
  );
  assert.equal(access.allowed, false);
  assert.equal(access.state, 'suspended');
});

test('12. Rappels automatiques J-7, J-3, J-0 sans doublons', () => {
  const exp = Date.UTC(2026, 3, 20, 0, 0, 0);
  const key = 'sub_12345';
  assert.deepEqual(
    getDueReminderThresholds({ expiresAtMs: exp, nowMs: exp - 6 * DAY_MS, sentReminders: [], periodKey: key }),
    [7],
  );
  assert.deepEqual(
    getDueReminderThresholds({ expiresAtMs: exp, nowMs: exp - 6 * DAY_MS, sentReminders: [`${key}:d7`], periodKey: key }),
    [],
  );
  assert.deepEqual(
    getDueReminderThresholds({ expiresAtMs: exp, nowMs: exp - 2 * DAY_MS, sentReminders: [`${key}:d7`], periodKey: key }),
    [3],
  );
  assert.deepEqual(
    getDueReminderThresholds({ expiresAtMs: exp, nowMs: exp + 1000, sentReminders: [`${key}:d7`, `${key}:d3`], periodKey: key }),
    [0],
  );
  assert.deepEqual(
    getDueReminderThresholds({ expiresAtMs: exp, nowMs: exp + 1000, sentReminders: [`${key}:d7`, `${key}:d3`, `${key}:d0`], periodKey: key }),
    [],
  );
});

test('13. Sécurité serveur : webhook raw body AVANT express.json, pas de faux succeeded Wave, idempotence présente', () => {
  const webhookPos = serverSrc.indexOf("'/api/webhooks/wave'");
  const jsonPos = serverSrc.indexOf('app.use(express.json(');
  assert.ok(webhookPos > 0, 'Route webhook manquante');
  assert.ok(jsonPos > webhookPos, 'express.raw webhook doit être monté AVANT express.json');
  assert.ok(serverSrc.includes("express.raw({ type: 'application/json'"), 'express.raw manquant sur le webhook');
  assert.ok(!serverSrc.includes("status: method === 'cod' ? 'pending' : 'succeeded'"), 'Faux succès sandbox encore présent dans /api/payments/initiate');
  assert.ok(!serverSrc.includes("paymentStatus: 'succeeded',"), 'Faux succès sandbox encore présent dans /api/payments/wave/status');
  assert.ok(serverSrc.includes("if (payment.status === 'succeeded')"), 'Garde idempotence manquante');
  assert.ok(subViewSrc.includes('/api/subscriptions/wave/verify'), 'Vérification serveur manquante sur retour success_url');
  assert.ok(!subViewSrc.includes('node:crypto'), 'node:crypto ne doit jamais être importé côté client');
});

test('14. Règles Firestore synchronisées et verrouillées (essai 7j unique client, admin seul pour paiements/activations/audit)', () => {
  assert.equal(rulesSrc, draftRulesSrc, 'firestore.rules et DRAFT_firestore.rules divergent');
  assert.match(rulesSrc, /function hasMerchantEntitlement\(uid\)/);
  assert.match(rulesSrc, /function isValidMerchantSubscription\(data\)/);
  assert.match(rulesSrc, /function isValidSubscriptionPayment\(data\)/);
  assert.match(rulesSrc, /function isValidMerchantTrial\(data\)/);
  assert.match(rulesSrc, /function isValidSubscriptionAuditLog\(data\)/);
  // Merchant self-init locked to pending + exact 7d request.time window + atomic merchantTrials sentinel + no update/delete
  assert.match(rulesSrc, /incoming\(\)\.status == 'pending'/);
  assert.match(rulesSrc, /incoming\(\)\.trialStartAt == request\.time/);
  assert.match(rulesSrc, /existsAfter\(\/databases\/\$\(database\)\/documents\/merchantTrials\/\$\(merchantId\)\)/);
  assert.match(rulesSrc, /match \/merchantSubscriptions\/\{merchantId\}[\s\S]*allow delete: if false;/);
  assert.match(rulesSrc, /match \/subscriptionPayments\/\{paymentId\}[\s\S]*isAdmin\(\)[\s\S]*allow delete: if false;/);
  assert.match(rulesSrc, /match \/subscriptionAuditLogs\/\{logId\}[\s\S]*isAdmin\(\)[\s\S]*allow update, delete: if false;/);
  assert.match(rulesSrc, /hasMerchantEntitlement\(incoming\(\)\.shopOwnerId\)/);
  assert.match(rulesSrc, /isActive == true/);
  assert.ok(!subClientSrc.includes('node:crypto'), 'subscriptionClient.ts ne doit jamais importer node:crypto');
});
