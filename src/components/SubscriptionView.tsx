import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../firebase';
import type { MerchantAccessState, SubscriptionPayment } from '../types/shopconnect';
import { formatXOF, getApiUrl, hasApiBackend } from '../utils/format';
import { loadMerchantPaymentHistoryClient } from '../utils/subscriptionClient';

const STATE_META: Record<
  MerchantAccessState,
  { label: string; description: string; toneClass: string }
> = {
  active: {
    label: 'Abonnement actif',
    description: 'Votre boutique est visible et toutes vos fonctionnalités de vente sont actives.',
    toneClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900',
  },
  trial_active: {
    label: 'Essai gratuit actif (7 jours)',
    description: 'Profitez gratuitement de toutes les fonctionnalités commerçant pendant votre période d’essai.',
    toneClass: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-900',
  },
  trial_expired: {
    label: 'Essai gratuit terminé',
    description: 'Votre période d’essai gratuite est terminée. Activez votre abonnement mensuel pour réactiver votre boutique.',
    toneClass: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900',
  },
  expired: {
    label: 'Abonnement expiré',
    description: 'Votre boutique est temporairement masquée. Renouvelez votre abonnement pour reprendre vos ventes.',
    toneClass: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900',
  },
  suspended: {
    label: 'Abonnement suspendu',
    description: 'Votre boutique a été suspendue. Contactez l’administration ou réglez votre abonnement pour réactivation.',
    toneClass: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900',
  },
  none: {
    label: 'Aucun abonnement actif',
    description: 'Activez votre essai gratuit ou réglez votre abonnement mensuel Wave Business.',
    toneClass: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
  },
};

const PAYMENT_STATUS_FR: Record<string, { label: string; cls: string }> = {
  succeeded: { label: 'Confirmé', cls: 'text-emerald-600 dark:text-emerald-400' },
  pending: { label: 'En attente', cls: 'text-amber-600 dark:text-amber-400' },
  failed: { label: 'Échoué', cls: 'text-rose-600 dark:text-rose-400' },
  cancelled: { label: 'Annulé', cls: 'text-slate-500' },
};

function formatDateFr(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function formatDateTimeFr(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SubscriptionView() {
  const {
    firebaseUser,
    userProfile,
    merchantSubscription,
    merchantSubscriptionLoading,
    merchantSubscriptionError,
    refreshMerchantSubscription,
    freeLaunchMode,
    wavePaymentsEnabled,
    notifyToast,
  } = useApp();

  const [history, setHistory] = useState<SubscriptionPayment[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyBanner, setVerifyBanner] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const apiAvailable = hasApiBackend();

  const loadHistory = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified || userProfile?.role !== 'merchant') return;
    setLoadingHistory(true);
    try {
      const payments = await loadMerchantPaymentHistoryClient(db, firebaseUser.uid);
      setHistory(payments);
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingHistory(false);
    }
  }, [firebaseUser, userProfile?.role]);

  useEffect(() => {
    if (!freeLaunchMode) {
      void refreshMerchantSubscription();
    }
    void loadHistory();
  }, [freeLaunchMode, refreshMerchantSubscription, loadHistory]);

  // Verify payment strictly server-side on Wave redirect return (never trust success_url alone)
  useEffect(() => {
    if (typeof window === 'undefined' || !firebaseUser || !apiAvailable) return;
    const params = new URLSearchParams(window.location.search);
    const subReturn = params.get('subscription');
    const refParam = params.get('ref') || '';
    const sessionParam = params.get('session_id') || '';

    if (!subReturn) return;

    const cleanUrl = () => {
      params.delete('subscription');
      params.delete('ref');
      params.delete('session_id');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`,
      );
    };

    if (subReturn === 'error') {
      setVerifyBanner({
        tone: 'error',
        text: 'Le paiement Wave Business n’a pas abouti ou a été annulé. Aucun montant n’a été validé.',
      });
      cleanUrl();
      return;
    }

    if (subReturn === 'success') {
      cleanUrl();
      setVerifying(true);
      setVerifyBanner({
        tone: 'info',
        text: 'Vérification du paiement auprès de Wave Business en cours...',
      });
      void (async () => {
        try {
          const token = await firebaseUser.getIdToken();
          const resp = await fetch(getApiUrl('/api/subscriptions/wave/verify'), {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              sessionId: sessionParam || undefined,
              clientReference: refParam || undefined,
            }),
          });
          const contentType = resp.headers.get('content-type') || '';
          if (!contentType.includes('application/json')) {
            setVerifyBanner({
              tone: 'error',
              text: 'Réponse invalide du serveur de vérification (JSON attendu).',
            });
            return;
          }
          const data = (await resp.json().catch(() => ({}))) as {
            verified?: boolean;
            paymentStatus?: string;
            error?: string;
          };
          if (resp.ok && data.verified) {
            setVerifyBanner({
              tone: 'success',
              text: 'Paiement confirmé par le serveur Wave Business ! Votre abonnement est actif pour 30 jours.',
            });
            notifyToast('Abonnement CHOP-CONNECT activé pour 30 jours', 'success');
          } else {
            setVerifyBanner({
              tone: 'info',
              text:
                data.error ||
                `Le paiement n’est pas encore confirmé par Wave Business (statut : ${data.paymentStatus || 'en attente'}). Actualisez dans quelques instants.`,
            });
          }
          await refreshMerchantSubscription();
          await loadHistory();
        } catch {
          setVerifyBanner({
            tone: 'error',
            text: 'Impossible de contacter le serveur pour vérifier le paiement Wave.',
          });
        } finally {
          setVerifying(false);
        }
      })();
    }
  }, [firebaseUser, apiAvailable, refreshMerchantSubscription, loadHistory, notifyToast]);

  const handleStartCheckout = async () => {
    if (!firebaseUser) return;
    if (freeLaunchMode || !wavePaymentsEnabled) {
      notifyToast('CHOP-CONNECT est actuellement en mode entièrement gratuit : aucun paiement n’est requis.', 'info');
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre adresse e-mail avant de payer.', 'info');
      return;
    }
    if (!apiAvailable) {
      notifyToast('Le serveur de paiement Wave Business n’est pas encore connecté.', 'error');
      return;
    }
    setCheckoutBusy(true);
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await fetch(getApiUrl('/api/subscriptions/wave/checkout'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}), // Amount is strictly server-side
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        notifyToast('Réponse invalide du serveur de paiement (JSON attendu).', 'error');
        return;
      }
      const data = (await resp.json().catch(() => ({}))) as {
        wave_launch_url?: string;
        error?: string;
      };
      if (!resp.ok || !data.wave_launch_url) {
        notifyToast(data.error || 'Impossible de lancer le paiement Wave Business.', 'error');
        return;
      }
      window.location.href = data.wave_launch_url;
    } catch {
      notifyToast('Erreur réseau lors de la création de la session Wave Business.', 'error');
    } finally {
      setCheckoutBusy(false);
    }
  };

  if (userProfile?.role !== 'merchant') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Abonnement réservé aux commerçants
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Les comptes Client et Livreur utilisent CHOP-CONNECT gratuitement sans abonnement.
        </p>
      </div>
    );
  }

  const summary = merchantSubscription;
  const sub = summary?.subscription ?? null;
  const access = summary?.access ?? {
    allowed: false,
    state: 'none' as MerchantAccessState,
    daysRemaining: 0,
    isTrial: false,
    expiresAtMs: null,
  };
  const priceXof = summary?.priceXof ?? 5000;
  const durationDays = summary?.durationDays ?? 30;
  const meta = STATE_META[access.state] || STATE_META.none;
  const activeStartDate =
    access.state === 'trial_active' || access.state === 'trial_expired'
      ? sub?.trialStartAt
      : sub?.startAt;
  const activeEndDate =
    access.state === 'trial_active' || access.state === 'trial_expired'
      ? sub?.trialEndAt
      : sub?.expiresAt;
  const lastPayment = summary?.lastPayment ?? history[0] ?? null;

  return (
    <div className="space-y-5">
      {/* Return verification banner */}
      {verifyBanner && (
        <div
          className={`rounded-2xl border p-4 flex items-start gap-3 text-xs sm:text-sm ${
            verifyBanner.tone === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : verifyBanner.tone === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-900 text-sky-800 dark:text-sky-200'
          }`}
        >
          {verifyBanner.tone === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <span className="font-medium leading-relaxed">{verifyBanner.text}</span>
        </div>
      )}

      {/* Free Launch Mode card */}
      {freeLaunchMode && (
        <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/80 dark:bg-emerald-950/35 p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-bold text-emerald-950 dark:text-emerald-100">
                CHOP-CONNECT — Phase de lancement gratuite
              </h2>
              <p className="text-xs sm:text-sm text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
                Tous les commerçants peuvent créer leur boutique, publier librement et utiliser toutes les fonctionnalités sans aucun paiement ni abonnement jusqu’à une décision ultérieure de l’administrateur.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/70 border border-emerald-200/80 dark:border-emerald-900/70 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">Abonnement</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">0 FCFA (désactivé)</p>
            </div>
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/70 border border-emerald-200/80 dark:border-emerald-900/70 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">Commission plateforme</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">0 % pendant le lancement</p>
            </div>
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/70 border border-emerald-200/80 dark:border-emerald-900/70 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">Wave Business</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                {wavePaymentsEnabled ? 'Prêt (non requis)' : 'Préparé (inactif)'}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
            Vos données, votre historique et l’infrastructure Firestore / Render restent conservés. Aucune boutique n’est bloquée pour absence de paiement.
          </p>
        </section>
      )}

      {/* Error warning */}
      {!freeLaunchMode && merchantSubscriptionError && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Impossible de charger l’état de votre abonnement</p>
            <p>{merchantSubscriptionError}</p>
          </div>
        </div>
      )}

      {/* Trial expired prominent callout */}
      {!freeLaunchMode && access.state === 'trial_expired' && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm sm:text-base font-bold text-amber-950 dark:text-amber-100">
              Votre période d’essai gratuite est terminée
            </p>
            <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
              Votre boutique et vos publications sont mises en pause jusqu’à l’activation de votre abonnement mensuel.
            </p>
          </div>
          <button
            type="button"
            disabled={checkoutBusy || verifying || !summary?.waveConfigured}
            onClick={() => void handleStartCheckout()}
            className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {checkoutBusy ? 'Redirection Wave...' : `Activer mon abonnement — ${formatXOF(priceXof)}`}
          </button>
        </div>
      )}

      {/* Main subscription card (only shown when paid subscriptions are active) */}
      {!freeLaunchMode && (
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-emerald-600" />
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                Abonnement CHOP-CONNECT
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Obligatoire pour publier des produits, gérer vos stocks et recevoir des commandes.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={merchantSubscriptionLoading || verifying}
              onClick={() => {
                void refreshMerchantSubscription();
                void loadHistory();
              }}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${merchantSubscriptionLoading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>
        </div>

        {/* Status highlight */}
        <div className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${meta.toneClass}`}>
          <div className="space-y-0.5">
            <p className="text-sm font-bold flex items-center gap-1.5">
              {access.state === 'trial_active' && <Sparkles className="w-4 h-4" />}
              {access.state === 'active' && <CheckCircle2 className="w-4 h-4" />}
              {meta.label}
            </p>
            <p className="text-xs opacity-90">{meta.description}</p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <p className="text-xs uppercase font-semibold opacity-75">Jours restants</p>
            <p className="text-2xl font-mono-num font-extrabold leading-tight">
              {access.daysRemaining}
            </p>
          </div>
        </div>

        {/* KPI Details Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Prix mensuel</p>
            <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1">
              {formatXOF(priceXof)}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Durée</p>
            <p className="text-base sm:text-lg font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-1">
              {durationDays} jours
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Date de début
            </p>
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
              {formatDateFr(activeStartDate)}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Clock className="w-3 h-3" /> Date d’expiration
            </p>
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
              {formatDateFr(activeEndDate)}
            </p>
          </div>
        </div>

        {/* Last payment summary */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div>
            <p className="text-slate-500 dark:text-slate-400">Dernier paiement enregistré</p>
            {lastPayment ? (
              <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatXOF(lastPayment.amount)} via Wave Business · Réf.{' '}
                <span className="font-mono-num">{lastPayment.clientReference}</span>
              </p>
            ) : (
              <p className="font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                Aucun paiement effectué pour le moment.
              </p>
            )}
          </div>
          {lastPayment && (
            <div className="sm:text-right">
              <span className={`font-bold ${PAYMENT_STATUS_FR[lastPayment.status]?.cls || ''}`}>
                {PAYMENT_STATUS_FR[lastPayment.status]?.label || lastPayment.status}
              </span>
              <p className="text-[11px] text-slate-400">
                {formatDateTimeFr(lastPayment.paidAt || lastPayment.createdAt)}
              </p>
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            disabled={checkoutBusy || verifying || !apiAvailable || !summary?.waveConfigured || !wavePaymentsEnabled}
            onClick={() => void handleStartCheckout()}
            className="flex-1 h-12 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <ExternalLink className="w-4 h-4" />
            {checkoutBusy
              ? 'Connexion à Wave Business...'
              : `PAYER ${formatXOF(priceXof)} AVEC WAVE`}
          </button>

          <button
            type="button"
            disabled={checkoutBusy || verifying || !apiAvailable || !summary?.waveConfigured || !wavePaymentsEnabled}
            onClick={() => void handleStartCheckout()}
            className="sm:w-auto h-12 px-5 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCw className="w-4 h-4" />
            RENOUVELER MON ABONNEMENT
          </button>
        </div>

        {summary && (!summary.waveConfigured || !wavePaymentsEnabled) && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl px-3.5 py-2.5">
            {!wavePaymentsEnabled
              ? 'Le paiement automatique Wave Business est préparé techniquement mais reste désactivé par l’administrateur.'
              : 'Mode 100 % Firestore actif : votre essai gratuit de 7 jours et votre suivi d’abonnement sont gérés par les règles Firestore. Le paiement en ligne automatique Wave Business nécessite un serveur externe configuré avec WAVE_API_KEY.'}
          </p>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Le paiement est vérifié de manière sécurisée côté serveur avant toute activation ou prolongation (+30 jours à partir de la fin actuelle si votre abonnement est encore actif).
        </p>
      </section>
      )}

      {/* Payment history */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Historique des paiements ({history.length})
          </h3>
          {loadingHistory && <span className="text-[11px] text-slate-400">Chargement...</span>}
        </div>
        {history.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Aucune transaction d’abonnement enregistrée.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Référence</th>
                  <th className="py-3 px-4 font-semibold">Session Wave</th>
                  <th className="py-3 px-4 font-semibold">Montant</th>
                  <th className="py-3 px-4 font-semibold">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((p) => {
                  const st = PAYMENT_STATUS_FR[p.status] || { label: p.status, cls: '' };
                  return (
                    <tr key={p.id}>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {formatDateTimeFr(p.paidAt || p.createdAt)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {p.clientReference}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                        {p.transactionId || p.waveSessionId || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatXOF(p.amount)}
                      </td>
                      <td className={`py-3 px-4 font-semibold whitespace-nowrap ${st.cls}`}>
                        {st.label}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
