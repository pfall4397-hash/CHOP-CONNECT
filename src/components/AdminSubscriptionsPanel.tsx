import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  History,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../firebase';
import type { MerchantAccessState } from '../types/shopconnect';
import { formatXOF, getFriendlyErrorMessage } from '../utils/format';
import {
  loadAdminSubscriptionsClient,
  runAdminSubscriptionActionClient,
  updateAdminSubscriptionPriceClient,
} from '../utils/subscriptionClient';
import type { AdminSubsPayloadClient } from '../utils/subscriptionClient';

type AdminSubsPayload = AdminSubsPayloadClient;

const STATE_LABELS: Record<MerchantAccessState, { label: string; cls: string }> = {
  active: { label: 'Actif (payé)', cls: 'text-emerald-700 dark:text-emerald-400' },
  trial_active: { label: 'Essai gratuit', cls: 'text-sky-700 dark:text-sky-400' },
  trial_expired: { label: 'Essai terminé', cls: 'text-amber-700 dark:text-amber-400' },
  expired: { label: 'Expiré', cls: 'text-rose-700 dark:text-rose-400' },
  suspended: { label: 'Suspendu', cls: 'text-rose-700 dark:text-rose-400' },
  none: { label: 'Non initialisé', cls: 'text-slate-500' },
};

function fmtDate(val?: string | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR');
}

function fmtDateTime(val?: string | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminSubscriptionsPanel() {
  const { firebaseUser, freeLaunchMode, wavePaymentsEnabled, updateLaunchSettings, notifyToast } = useApp();
  const [data, setData] = useState<AdminSubsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmSwitch, setConfirmSwitch] = useState<'disable_free' | 'enable_wave' | null>(null);
  const [priceDraft, setPriceDraft] = useState('5000');
  const [priceNote, setPriceNote] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const payload = await loadAdminSubscriptionsClient(db);
      setData(payload);
      setPriceDraft(String(payload.priceXof || 5000));
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Impossible de charger les abonnements.'));
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleMerchantAction = async (
    merchantId: string,
    action: 'activate' | 'extend_30d' | 'suspend',
  ) => {
    if (!firebaseUser) return;
    setBusyId(`${merchantId}_${action}`);
    try {
      await runAdminSubscriptionActionClient(db, {
        merchantId,
        action,
        note: (noteDrafts[merchantId] || '').trim(),
        adminId: firebaseUser.uid,
        adminEmail: firebaseUser.email || '',
      });
      setNoteDrafts((prev) => ({ ...prev, [merchantId]: '' }));
      notifyToast(
        action === 'suspend'
          ? 'Abonnement suspendu'
          : action === 'extend_30d'
            ? 'Abonnement prolongé de 30 jours'
            : 'Abonnement activé (30 jours)',
        'success',
      );
      await loadData();
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Action refusée.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdatePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const amountXof = Math.round(Number(priceDraft));
    if (!Number.isFinite(amountXof) || amountXof < 100 || amountXof > 1_000_000) {
      notifyToast('Tarif invalide (entre 100 et 1 000 000 FCFA).', 'error');
      return;
    }
    setBusyId('price');
    try {
      await updateAdminSubscriptionPriceClient(db, {
        amountXof,
        note: priceNote.trim(),
        adminId: firebaseUser.uid,
        adminEmail: firebaseUser.email || '',
      });
      setPriceNote('');
      notifyToast(`Tarif futur mis à jour : ${formatXOF(amountXof)} / 30 jours`, 'success');
      await loadData();
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de modifier le tarif.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Gestion des abonnements Wave Business
          </h3>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadData()}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Mode lancement gratuit & Intégration Wave Business
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tant que le mode lancement gratuit est actif, aucun abonnement ni frais plateforme n’est demandé et aucune boutique n’est bloquée.
            </p>
          </div>
          <span
            className={`text-xs font-bold px-3 py-1.5 rounded-xl border ${
              freeLaunchMode
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
            }`}
          >
            {freeLaunchMode ? 'Phase gratuite active' : 'Mode abonnements actif'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Accès 100 % gratuit (Lancement)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {freeLaunchMode
                  ? 'Activé : aucune obligation de paiement.'
                  : 'Désactivé : les abonnements commerçants s’appliquent.'}
              </p>
            </div>
            <button
              type="button"
              disabled={busyId === 'launch'}
              onClick={async () => {
                if (freeLaunchMode) {
                  setConfirmSwitch('disable_free');
                  return;
                }
                setBusyId('launch');
                try {
                  await updateLaunchSettings({ freeLaunchMode: true });
                  notifyToast('Mode lancement gratuit réactivé pour tous.', 'success');
                } catch (err) {
                  notifyToast(getFriendlyErrorMessage(err, 'Impossible de modifier le mode.'), 'error');
                } finally {
                  setBusyId(null);
                }
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
            >
              {freeLaunchMode ? 'Quitter le mode gratuit' : 'Activer le mode gratuit'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Paiement en ligne Wave Business
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {wavePaymentsEnabled
                  ? 'Activé : sessions Wave autorisées.'
                  : 'En attente : code conservé, paiements désactivés.'}
              </p>
            </div>
            <button
              type="button"
              disabled={busyId === 'wave'}
              onClick={async () => {
                if (!wavePaymentsEnabled) {
                  setConfirmSwitch('enable_wave');
                  return;
                }
                setBusyId('wave');
                try {
                  await updateLaunchSettings({ wavePaymentsEnabled: false });
                  notifyToast('Paiements Wave Business mis en pause.', 'info');
                } catch (err) {
                  notifyToast(getFriendlyErrorMessage(err, 'Impossible de modifier Wave.'), 'error');
                } finally {
                  setBusyId(null);
                }
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
            >
              {wavePaymentsEnabled ? 'Désactiver Wave' : 'Préparer / Activer Wave'}
            </button>
          </div>
        </div>

        {confirmSwitch && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-100">
            <p className="leading-relaxed">
              {confirmSwitch === 'disable_free'
                ? 'Confirmer la fin du mode entièrement gratuit ? Les règles d’abonnement redeviendront actives pour les commerçants.'
                : 'Confirmer l’activation des sessions de paiement Wave Business (si WAVE_API_KEY est configurée sur Render) ?'}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmSwitch(null)}
                className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyId === 'confirm'}
                onClick={async () => {
                  const target = confirmSwitch;
                  setBusyId('confirm');
                  try {
                    if (target === 'disable_free') {
                      await updateLaunchSettings({ freeLaunchMode: false });
                      notifyToast('Mode abonnements réactivé.', 'info');
                    } else {
                      await updateLaunchSettings({ wavePaymentsEnabled: true });
                      notifyToast('Intégration Wave Business autorisée.', 'success');
                    }
                    setConfirmSwitch(null);
                  } catch (err) {
                    notifyToast(getFriendlyErrorMessage(err, 'Action impossible.'), 'error');
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50"
              >
                Confirmer
              </button>
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{errorMsg}</p>
        </div>
      )}

      {data && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Commerçants</p>
              <p className="text-lg font-mono-num font-bold mt-1">{data.kpis.totalMerchants}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Payés actifs</p>
              <p className="text-lg font-mono-num font-bold text-emerald-600 mt-1">{data.kpis.activePaid}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Essai 7j actif</p>
              <p className="text-lg font-mono-num font-bold text-sky-600 mt-1">{data.kpis.activeTrials}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Expirés / Suspendus</p>
              <p className="text-lg font-mono-num font-bold text-rose-600 mt-1">{data.kpis.expiredOrSuspended}</p>
            </div>
            <div className="col-span-2 lg:col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Revenus confirmés</p>
              <p className="text-lg font-mono-num font-bold text-emerald-600 mt-1 truncate">
                {formatXOF(data.kpis.totalRevenueXof)}
              </p>
            </div>
          </div>

          {/* Tariff settings */}
          <form
            onSubmit={handleUpdatePrice}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tarif mensuel futur (30 jours)
              </h4>
              <span className="text-[11px] text-slate-500">
                Wave API : {data.waveConfigured ? 'Configurée' : 'Non configurée'} · Webhook :{' '}
                {data.webhookConfigured ? 'Configuré' : 'Non configuré'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              La modification s’applique uniquement aux prochains paiements sans altérer les transactions déjà initiées.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="number"
                min={100}
                max={1000000}
                required
                value={priceDraft}
                onChange={(e) => setPriceDraft(e.target.value)}
                className="sm:w-36 px-3 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                type="text"
                maxLength={200}
                value={priceNote}
                onChange={(e) => setPriceNote(e.target.value)}
                placeholder="Motif du changement (optionnel)"
                className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busyId === 'price'}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap disabled:opacity-50"
              >
                {busyId === 'price' ? 'Enregistrement...' : 'Mettre à jour le tarif'}
              </button>
            </div>
          </form>

          {/* Merchants list */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Comptes commerçants ({data.merchants.length})
              </h4>
            </div>
            {data.merchants.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Aucun compte commerçant trouvé.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.merchants.map((m) => {
                  const accessState = m.access?.state ?? 'none';
                  const daysRemaining = m.access?.daysRemaining ?? 0;
                  const st = STATE_LABELS[accessState] || STATE_LABELS.none;
                  const expIso =
                    accessState === 'trial_active' || accessState === 'trial_expired'
                      ? m.subscription?.trialEndAt
                      : m.subscription?.expiresAt;
                  return (
                    <div key={m.merchantId} className="p-4 space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              {m.shopName || m.displayName}
                            </span>
                            <span className={`font-semibold uppercase ${st.cls}`}>{st.label}</span>
                            {daysRemaining > 0 && (
                              <span className="font-mono-num text-slate-500">
                                ({daysRemaining}j)
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 break-all">
                            {m.displayName} · {m.email || 'Sans e-mail'} · Expiration : {fmtDate(expIso)} · Boutique :{' '}
                            {m.shopId ? (m.shopActive ? 'Active' : 'Masquée') : 'Non créée'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            maxLength={200}
                            value={noteDrafts[m.merchantId] || ''}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({ ...prev, [m.merchantId]: e.target.value }))
                            }
                            placeholder="Note audit..."
                            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-36"
                          />
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleMerchantAction(m.merchantId, 'activate')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                          >
                            Activer 30j
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleMerchantAction(m.merchantId, 'extend_30d')}
                            className="px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-semibold disabled:opacity-50"
                          >
                            +30j
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleMerchantAction(m.merchantId, 'suspend')}
                            className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold disabled:opacity-50"
                          >
                            Suspendre
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Payment history */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Paiements d’abonnement Wave ({data.payments.length})
              </h4>
            </div>
            {data.payments.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Aucun paiement enregistré.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Date</th>
                      <th className="py-2.5 px-4 font-semibold">Commerçant</th>
                      <th className="py-2.5 px-4 font-semibold">Référence</th>
                      <th className="py-2.5 px-4 font-semibold">ID Wave</th>
                      <th className="py-2.5 px-4 font-semibold">Montant</th>
                      <th className="py-2.5 px-4 font-semibold">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 whitespace-nowrap">{fmtDateTime(p.paidAt || p.createdAt)}</td>
                        <td className="py-2.5 px-4 font-mono-num whitespace-nowrap">{p.merchantId.slice(0, 10)}…</td>
                        <td className="py-2.5 px-4 font-mono-num whitespace-nowrap">{p.clientReference}</td>
                        <td className="py-2.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                          {p.transactionId || p.waveSessionId || '—'}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num font-bold whitespace-nowrap">{formatXOF(p.amount)}</td>
                        <td className="py-2.5 px-4 font-semibold whitespace-nowrap">{p.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Audit log */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-600" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Journal d’audit administrateur ({data.auditLogs.length})
              </h4>
            </div>
            {data.auditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <ShieldCheck className="w-4 h-4" /> Aucune action manuelle enregistrée.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-slate-100 uppercase">
                        {log.action}
                      </span>{' '}
                      <span className="text-slate-500">
                        · {log.merchantId === 'global' ? 'Tarif global' : log.merchantId} · {log.note}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">
                      {log.adminEmail || log.adminId.slice(0, 8)} · {fmtDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
