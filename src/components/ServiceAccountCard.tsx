import React, { useCallback, useEffect, useState } from 'react';
import { Wrench, Phone, MapPin, User, Check, Loader2, WifiOff, RefreshCw } from 'lucide-react';
import { deleteField, doc, getDoc, getDocFromCache, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, isFirestoreOfflineError, logFirestoreError, OperationType } from '../firebase';
import type { ServiceAccount } from '../types/shopconnect';
import { clampStr, getFriendlyErrorMessage } from '../utils/format';

interface ServiceAccountCardProps {
  onSaved?: (account: ServiceAccount) => void;
  compact?: boolean;
}

export function ServiceAccountCard({ onSaved, compact = false }: ServiceAccountCardProps) {
  const { firebaseUser, userProfile, setIsAuthModalOpen, notifyToast } = useApp();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [offlineError, setOfflineError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [existingAccount, setExistingAccount] = useState<ServiceAccount | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [quartier, setQuartier] = useState('');
  const [city, setCity] = useState('');

  const applyProfileDefaults = useCallback(() => {
    setName(userProfile?.displayName || firebaseUser?.displayName || '');
    setPhone(userProfile?.phone || '');
    setQuartier(userProfile?.quartier || '');
    setCity(userProfile?.city || 'Dakar');
  }, [userProfile?.displayName, userProfile?.phone, userProfile?.quartier, userProfile?.city, firebaseUser?.displayName]);

  const applyAccount = useCallback(
    (data: ServiceAccount) => {
      setExistingAccount(data);
      setName(data.name || '');
      setPhone(data.phone || '');
      setQuartier(data.quartier || '');
      setCity(data.city || userProfile?.city || '');
    },
    [userProfile?.city],
  );

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || !firebaseUser.emailVerified) {
      setOfflineError(false);
      setExistingAccount(null);
      applyProfileDefaults();
      return;
    }

    let cancelled = false;
    const ref = doc(db, 'serviceAccounts', uid);
    setLoading(true);
    setOfflineError(false);

    const loadAccount = async () => {
      try {
        const snap = await getDoc(ref);
        if (cancelled) return;
        if (snap.exists()) {
          applyAccount(snap.data() as ServiceAccount);
        } else {
          setExistingAccount(null);
          applyProfileDefaults();
        }
      } catch (err) {
        if (cancelled) return;
        if (isFirestoreOfflineError(err)) {
          setOfflineError(true);
          try {
            const cachedSnap = await getDocFromCache(ref);
            if (!cancelled && cachedSnap.exists()) {
              applyAccount(cachedSnap.data() as ServiceAccount);
              return;
            }
          } catch {
            // No cached document yet — fall back to profile defaults
          }
          if (!cancelled) {
            setExistingAccount(null);
            applyProfileDefaults();
          }
        } else {
          logFirestoreError(err, OperationType.GET, `serviceAccounts/${uid}`);
          applyProfileDefaults();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadAccount();

    return () => {
      cancelled = true;
    };
  }, [
    firebaseUser?.uid,
    firebaseUser?.emailVerified,
    reloadTick,
    applyAccount,
    applyProfileDefaults,
  ]);

  useEffect(() => {
    if (!offlineError) return;
    const handleOnline = () => setReloadTick((n) => n + 1);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [offlineError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de créer votre compte services.', 'info');
      return;
    }

    const cleanName = clampStr(name, 80);
    const cleanPhone = clampStr(phone, 30);
    const cleanQuartier = clampStr(quartier, 80);
    const cleanCity = clampStr(city, 80);

    if (cleanName.length < 2) {
      notifyToast('Veuillez saisir votre nom (2 caractères minimum).', 'error');
      return;
    }
    if (cleanPhone.length < 4) {
      notifyToast('Veuillez saisir un numéro de téléphone valide.', 'error');
      return;
    }
    if (cleanQuartier.length < 1) {
      notifyToast('Veuillez indiquer votre quartier.', 'error');
      return;
    }

    setSaving(true);
    try {
      const ref = doc(db, 'serviceAccounts', firebaseUser.uid);
      if (existingAccount) {
        const updatePayload: Record<string, unknown> = {
          uid: firebaseUser.uid,
          name: cleanName,
          phone: cleanPhone,
          quartier: cleanQuartier,
          city: cleanCity ? cleanCity : deleteField(),
          updatedAt: serverTimestamp(),
        };
        await updateDoc(ref, updatePayload);
        const saved: ServiceAccount = {
          uid: firebaseUser.uid,
          name: cleanName,
          phone: cleanPhone,
          quartier: cleanQuartier,
          city: cleanCity || undefined,
          createdAt: existingAccount.createdAt,
        };
        setExistingAccount(saved);
        setOfflineError(false);
        onSaved?.(saved);
        notifyToast('Compte services mis à jour.', 'success');
      } else {
        const createPayload: Record<string, unknown> = {
          uid: firebaseUser.uid,
          name: cleanName,
          phone: cleanPhone,
          quartier: cleanQuartier,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanCity) createPayload.city = cleanCity;
        await setDoc(ref, createPayload);
        const saved: ServiceAccount = {
          uid: firebaseUser.uid,
          name: cleanName,
          phone: cleanPhone,
          quartier: cleanQuartier,
          city: cleanCity || undefined,
          createdAt: new Date().toISOString(),
        };
        setExistingAccount(saved);
        setOfflineError(false);
        onSaved?.(saved);
        notifyToast('Compte services créé avec succès !', 'success');
      }
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’enregistrer le compte services.'), 'error');
      if (isFirestoreOfflineError(err)) {
        setOfflineError(true);
      } else {
        logFirestoreError(
          err,
          existingAccount ? OperationType.UPDATE : OperationType.CREATE,
          `serviceAccounts/${firebaseUser.uid}`,
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl ${
        compact ? 'p-4' : 'p-5 sm:p-6 max-w-2xl'
      } space-y-4`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Wrench className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              Compte services (SVC)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nom, numéro de téléphone et quartier pour publier vos services plus vite.
            </p>
          </div>
        </div>
        {existingAccount && (
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold shrink-0">
            Actif
          </span>
        )}
      </div>

      {offlineError && !loading && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Connexion temporairement indisponible. Les données affichées proviennent du cache local.</span>
          </div>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/60 hover:bg-amber-200 dark:hover:bg-amber-900 font-semibold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Réessayer</span>
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
          <span>Chargement du compte services...</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-emerald-600" />
                Nom *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Moussa Diop Plomberie"
                className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-600" />
                Numéro de téléphone *
              </label>
              <input
                type="tel"
                required
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+221 77 000 00 00"
                className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                Quartier *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={quartier}
                onChange={(e) => setQuartier(e.target.value)}
                placeholder="Ex: Médina, Yoff, Parcelles Assainies..."
                className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ville (optionnel)
              </label>
              <input
                type="text"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Dakar"
                className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{existingAccount ? 'Mettre à jour mon compte services' : 'Créer mon compte services'}</span>
          </button>
        </form>
      )}
    </section>
  );
}
