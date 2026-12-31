import React, { useEffect, useState } from 'react';
import {
  X,
  Lock,
  Mail,
  Phone,
  User as UserIcon,
  ArrowRight,
  MailCheck,
  ExternalLink,
  MapPin,
  Sparkles,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useApp } from '../context/AppContext';
import type { UserRole } from '../types/shopconnect';
import {
  REGION_NAMES,
  getCommunes,
  getDepartments,
  getQuartiers,
} from '../data/senegalLocations';

const FIREBASE_AUTHORIZED_DOMAINS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('auth/operation-not-allowed')) {
    return 'La connexion par e-mail/mot de passe doit être activée dans la console Firebase, ou utilisez directement le bouton Google ci-dessous.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'Adresse e-mail ou mot de passe incorrect.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'Un compte existe déjà avec cette adresse e-mail.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Veuillez saisir une adresse e-mail valide.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Le mot de passe doit contenir au moins 6 caractères.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'La fenêtre de connexion Google a été fermée avant la fin.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Votre navigateur a bloqué la fenêtre Google. Autorisez les popups et réessayez.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Trop de tentatives. Veuillez patienter quelques instants avant de réessayer.';
  }
  if (raw.includes('auth/network-request-failed') || /failed to fetch|load failed|networkerror/i.test(raw)) {
    return 'Connexion réseau impossible. Vérifiez votre accès internet et réessayez.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return host
      ? `Le domaine « ${host} » n’est pas autorisé pour la connexion Google dans Firebase. Ajoutez « ${host} » dans Firebase Console → Authentication → Paramètres → Domaines autorisés, ou utilisez l’inscription par e-mail ci-dessous.`
      : 'Ce domaine n’est pas encore autorisé dans Firebase Authentication. Ajoutez votre domaine dans Firebase Console → Authentication → Paramètres → Domaines autorisés.';
  }
  if (raw.includes('auth/user-disabled')) {
    return 'Ce compte a été désactivé. Contactez le support SHOP CONNECT.';
  }
  return raw || 'Échec de l’opération';
}

export function AuthModal() {
  const {
    isAuthModalOpen,
    setIsAuthModalOpen,
    firebaseUser,
    resendEmailVerification,
    reloadUserVerification,
    signInWithGoogle,
    registerWithEmail,
    loginWithEmail,
    resetPassword,
    notifyToast,
  } = useApp();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'verify-email'>('login');
  const [role] = useState<UserRole>('client');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+221 ');
  const [password, setPassword] = useState('');
  const [region, setRegion] = useState('Dakar');
  const [department, setDepartment] = useState('Dakar');
  const [commune, setCommune] = useState('Dakar-Plateau');
  const [quartier, setQuartier] = useState('Plateau');
  const [verifyInfoMsg, setVerifyInfoMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const availableDepartments = getDepartments(region);
  const availableCommunes = getCommunes(region, department);
  const availableQuartiers = getQuartiers(region, department, commune);

  const handleRegionChange = (nextRegion: string) => {
    setRegion(nextRegion);
    const depts = getDepartments(nextRegion);
    const nextDept = depts[0] || '';
    setDepartment(nextDept);
    const comms = getCommunes(nextRegion, nextDept);
    const nextComm = comms[0] || '';
    setCommune(nextComm);
    const quarts = getQuartiers(nextRegion, nextDept, nextComm);
    setQuartier(quarts[0] || '');
  };

  const handleDepartmentChange = (nextDept: string) => {
    setDepartment(nextDept);
    const comms = getCommunes(region, nextDept);
    const nextComm = comms[0] || '';
    setCommune(nextComm);
    const quarts = getQuartiers(region, nextDept, nextComm);
    setQuartier(quarts[0] || '');
  };

  const handleCommuneChange = (nextComm: string) => {
    setCommune(nextComm);
    const quarts = getQuartiers(region, department, nextComm);
    setQuartier(quarts[0] || '');
  };

  useEffect(() => {
    if (!isAuthModalOpen) {
      if (mode === 'verify-email') {
        setMode('login');
        setVerifyInfoMsg('');
        setErrorMsg('');
      }
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !loading) {
        setIsAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAuthModalOpen, loading, mode, setIsAuthModalOpen]);

  if (!isAuthModalOpen) return null;

  const targetEmail = firebaseUser?.email || email.trim();

  const handleGoogle = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      await signInWithGoogle(role);
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      if (mode === 'forgot') {
        if (!email.trim()) throw new Error('Veuillez saisir votre adresse e-mail.');
        await resetPassword(email);
        setMode('login');
      } else if (mode === 'register') {
        if (!displayName.trim() || !email.trim() || password.length < 6) {
          throw new Error('Nom complet, e-mail et mot de passe (6+ caractères) requis.');
        }
        if (!region || !commune) {
          throw new Error('Veuillez sélectionner votre région et votre commune.');
        }
        await registerWithEmail({
          displayName,
          email,
          phone,
          password,
          role,
          region,
          department,
          commune,
          quartier,
          city: commune || region,
        });
        setMode('verify-email');
        setVerifyInfoMsg(
          `Un lien de confirmation vient d’être envoyé à ${email.trim()}. Ouvrez votre boîte e-mail, validez le lien puis cliquez sur « J’ai validé le lien ».`,
        );
      } else if (mode === 'login') {
        if (!email.trim() || !password) {
          throw new Error('E-mail et mot de passe requis.');
        }
        const res = await loginWithEmail(email, password);
        if (!res.emailVerified) {
          setMode('verify-email');
          setVerifyInfoMsg(
            `Confirmez votre adresse e-mail via le lien envoyé à ${email.trim()}, puis cliquez sur « J’ai validé le lien ».`,
          );
        }
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
      notifyToast('Vérifiez vos informations de connexion', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) setIsAuthModalOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="./pwa-192x192.png"
              alt="SHOP CONNECT"
              className="w-10 h-10 rounded-xl object-cover shadow-sm shrink-0"
            />
            <div className="min-w-0">
              <h2 id="auth-modal-title" className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                {mode === 'verify-email'
                  ? 'Vérification de votre e-mail'
                  : mode === 'login'
                    ? 'Connexion à SHOP CONNECT'
                    : mode === 'register'
                      ? 'Créer un compte'
                      : 'Récupération du mot de passe'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {mode === 'verify-email'
                  ? 'Validez votre adresse e-mail pour activer toutes les fonctionnalités'
                  : 'Achetez en toute confiance ou ouvrez votre boutique'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(false)}
            aria-label="Fermer"
            className="glass-icon-btn h-10 w-10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 flex-1 min-h-0 overflow-y-auto">
          {mode === 'verify-email' ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-3">
                <MailCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Compte : {targetEmail || 'Votre adresse e-mail'}
                  </p>
                  <p>
                    Ouvrez le message de confirmation envoyé dans votre boîte e-mail (y compris les spams) et cliquez sur le lien.
                  </p>
                </div>
              </div>

              {verifyInfoMsg && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                  {verifyInfoMsg}
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Une fois le lien cliqué dans votre boîte e-mail, appuyez sur le bouton ci-dessous pour activer votre session.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={async () => {
                      setLoading(true);
                      try {
                        const ok = await reloadUserVerification();
                        if (ok) setIsAuthModalOpen(false);
                      } finally {
                        setLoading(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    J’ai validé le lien
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={async () => {
                      setLoading(true);
                      try {
                        await resendEmailVerification();
                      } catch (err) {
                        setErrorMsg(formatAuthError(err));
                      } finally {
                        setLoading(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    Renvoyer le lien
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsAuthModalOpen(false)}
                className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Fermer et continuer plus tard
              </button>
            </div>
          ) : (
            <>
              {/* Unified Account Notice */}
              <div className="p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Un seul compte pour acheter et vendre
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Commandez chez les commerçants de votre ville et ouvrez votre propre boutique à tout moment.
                  </p>
                </div>
              </div>

              {/* Primary Google Sign-In */}
              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full h-11 flex items-center justify-center gap-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition-colors disabled:opacity-60"
              >
                <span>Continuer avec Google</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 text-xs text-slate-400">ou par e-mail / téléphone</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 space-y-2">
                  <p>{errorMsg}</p>
                  {errorMsg.includes('Domaines autorisés') && (
                    <a
                      href={FIREBASE_AUTHORIZED_DOMAINS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold underline hover:opacity-80"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Autoriser ce domaine dans Firebase Console
                    </a>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Nom complet
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="text"
                          required
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Ex : Moussa Diop"
                          className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Téléphone (Sénégal)
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+221 77 000 00 00"
                          className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    {/* Localisation hiérarchique obligatoire */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        Votre localisation locale (modifiable dans le profil)
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-1">Région</label>
                          <select
                            value={region}
                            onChange={(e) => handleRegionChange(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            {REGION_NAMES.map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-1">Département</label>
                          <select
                            value={department}
                            onChange={(e) => handleDepartmentChange(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            {availableDepartments.map((d) => (
                              <option key={d} value={d}>{d}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-1">Commune</label>
                          <select
                            value={commune}
                            onChange={(e) => handleCommuneChange(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            {availableCommunes.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-1">Quartier</label>
                          <select
                            value={quartier}
                            onChange={(e) => setQuartier(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            {availableQuartiers.map((q) => (
                              <option key={q} value={q}>{q}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Adresse e-mail
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="vous@exemple.sn"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {mode !== 'forgot' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Mot de passe
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 6 caractères"
                        className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {loading
                    ? 'Traitement...'
                    : mode === 'login'
                      ? 'Se connecter'
                      : mode === 'register'
                        ? 'Créer mon compte'
                        : 'Envoyer le lien de récupération'}
                </button>
              </form>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-2">
                {mode !== 'register' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setMode('register');
                    }}
                    className="hover:text-emerald-600 font-medium"
                  >
                    Créer un compte
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setMode('login');
                    }}
                    className="hover:text-emerald-600 font-medium"
                  >
                    Déjà inscrit ? Se connecter
                  </button>
                )}
                {mode !== 'forgot' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setMode('forgot');
                    }}
                    className="hover:text-emerald-600"
                  >
                    Mot de passe oublié ?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setMode('login');
                    }}
                    className="hover:text-emerald-600"
                  >
                    Retour à la connexion
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

