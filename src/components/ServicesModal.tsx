import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Search,
  Wrench,
  Phone,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Pencil,
  Upload,
  Link2,
  Image as ImageIcon,
  Copy,
  Clock,
  ArrowLeft,
  Loader2,
  Check,
  Hammer,
  Droplets,
  Tv,
  Sparkles,
  Zap,
  Briefcase,
  UserCog,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import {
  MAX_SERVICE_POSTERS,
  SERVICE_CATEGORIES,
  type ServiceAccount,
  type ServiceCategory,
  type ServiceListing,
} from '../types/shopconnect';
import { ServiceAccountCard } from './ServiceAccountCard';
import { getMajorMarketCities } from '../data/senegalLocations';
import {
  clampStr,
  formatRelativeDate,
  getFriendlyErrorMessage,
  isSafeMediaUrl,
  resolveMediaUrl,
  sanitizeId,
} from '../utils/format';

function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null) {
    const ts = value as { toMillis?: () => number; seconds?: number };
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function getCategoryIcon(category: ServiceCategory) {
  switch (category) {
    case 'Maçonnerie':
      return Hammer;
    case 'Plomberie':
      return Droplets;
    case 'Installation Canal+':
      return Tv;
    case 'Ménage':
      return Sparkles;
    case 'Électricité':
      return Zap;
    default:
      return Briefcase;
  }
}

function ServicePosterWindow({ posters, title }: { posters: string[]; title: string }) {
  const [index, setIndex] = useState(0);
  const safePosters = useMemo(() => posters.filter(Boolean).slice(0, MAX_SERVICE_POSTERS), [posters]);

  useEffect(() => {
    setIndex(0);
  }, [safePosters.length, title]);

  if (safePosters.length === 0) {
    return (
      <div className="relative w-full h-full bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-950 flex flex-col items-center justify-center gap-2 text-white/35">
        <ImageIcon className="w-10 h-10" />
      </div>
    );
  }

  const currentIdx = Math.min(index, safePosters.length - 1);
  const currentUrl = resolveMediaUrl(safePosters[currentIdx]);

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden group select-none">
      <img
        src={currentUrl}
        alt={`${title} — affiche ${currentIdx + 1}`}
        loading="lazy"
        decoding="async"
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
      />
      {safePosters.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev - 1 + safePosters.length) % safePosters.length)}
            aria-label="Affiche précédente"
            className="glass-icon-btn-dark absolute left-2.5 top-[40%] -translate-y-1/2 z-20 w-9 h-9"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev + 1) % safePosters.length)}
            aria-label="Affiche suivante"
            className="glass-icon-btn-dark absolute right-2.5 top-[40%] -translate-y-1/2 z-20 w-9 h-9"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <div className="absolute top-[60px] right-3 z-20 px-2 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-white text-[11px] font-mono-num pointer-events-none">
            {currentIdx + 1}/{safePosters.length}
          </div>
          <div className="absolute top-[63px] left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/40 backdrop-blur-sm">
            {safePosters.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Voir l'affiche ${i + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  i === currentIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/55 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

interface ServicesModalProps {
  open: boolean;
  onClose: () => void;
}

export function ServicesModal({ open, onClose }: ServicesModalProps) {
  const {
    firebaseUser,
    userProfile,
    myShop,
    isAdmin,
    setIsAuthModalOpen,
    notifyToast,
    uploadMediaFile,
  } = useApp();

  const [services, setServices] = useState<ServiceListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<'all' | ServiceCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [serviceAccount, setServiceAccount] = useState<ServiceAccount | null>(null);
  const [editingService, setEditingService] = useState<ServiceListing | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('Maçonnerie');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Dakar');
  const [quartier, setQuartier] = useState('');
  const [posterUrls, setPosterUrls] = useState<string[]>([]);
  const [posterUrlDraft, setPosterUrlDraft] = useState('');
  const [uploadingPoster, setUploadingPoster] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const citySuggestions = useMemo(() => getMajorMarketCities(), []);

  useEffect(() => {
    if (!open || !firebaseUser?.uid || !firebaseUser.emailVerified) {
      setServiceAccount(null);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'serviceAccounts', firebaseUser.uid))
      .then((snap) => {
        if (!cancelled && snap.exists()) {
          setServiceAccount(snap.data() as ServiceAccount);
        }
      })
      .catch(() => {
        // optional prefill
      });
    return () => {
      cancelled = true;
    };
  }, [open, firebaseUser?.uid, firebaseUser?.emailVerified]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (formOpen) {
          setFormOpen(false);
          setEditingService(null);
        } else if (accountOpen) {
          setAccountOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, formOpen, accountOpen, onClose]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    let active = true;
    let unsubCurrent: (() => void) | null = null;

    const indexedQ = query(
      collection(db, 'services'),
      where('isActive', '==', true),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const fallbackQ = query(
      collection(db, 'services'),
      where('isActive', '==', true),
      limit(60),
    );

    const handleDocs = (docs: ServiceListing[]) => {
      const sorted = [...docs].sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
      setServices(sorted);
      setLoading(false);
    };

    unsubCurrent = onSnapshot(
      indexedQ,
      (snap) => {
        if (!active) return;
        handleDocs(snap.docs.map((d) => ({ ...(d.data() as ServiceListing), id: d.id })));
      },
      (err) => {
        if (!active) return;
        if ((err as { code?: string }).code === 'failed-precondition') {
          unsubCurrent = onSnapshot(
            fallbackQ,
            (snap) => {
              if (!active) return;
              handleDocs(snap.docs.map((d) => ({ ...(d.data() as ServiceListing), id: d.id })));
            },
            (fallbackErr) => {
              if (!active) return;
              setLoading(false);
              logFirestoreError(fallbackErr, OperationType.LIST, 'services');
            },
          );
          return;
        }
        setLoading(false);
        logFirestoreError(err, OperationType.LIST, 'services');
      },
    );

    return () => {
      active = false;
      unsubCurrent?.();
    };
  }, [open]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((svc) => {
      if (selectedCategory !== 'all' && svc.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        svc.title.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q) ||
        svc.city.toLowerCase().includes(q) ||
        (svc.quartier || '').toLowerCase().includes(q) ||
        svc.ownerName.toLowerCase().includes(q)
      );
    });
  }, [services, selectedCategory, searchQuery]);

  const resetForm = () => {
    setEditingService(null);
    setTitle('');
    setCategory('Maçonnerie');
    setDescription('');
    setPhone(serviceAccount?.phone || userProfile?.phone || '');
    setCity(serviceAccount?.city || userProfile?.city || 'Dakar');
    setQuartier(serviceAccount?.quartier || userProfile?.quartier || '');
    setPosterUrls([]);
    setPosterUrlDraft('');
    setUploadPercent(0);
  };

  const myActiveService = useMemo(() => {
    if (!firebaseUser?.uid) return null;
    return services.find((s) => s.ownerId === firebaseUser.uid && s.isActive) || null;
  }, [services, firebaseUser?.uid]);

  const isCommerceAccount = Boolean(
    !isAdmin && (userProfile?.accountCategory === 'commerce' || Boolean(myShop)),
  );

  const openCreateForm = () => {
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      notifyToast('Connectez-vous pour publier un service.', 'info');
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de publier un service.', 'info');
      return;
    }
    if (isCommerceAccount) {
      notifyToast(
        'Votre compte est configuré en catégorie COMMERCE. Utilisez un compte distinct pour publier un service.',
        'error',
      );
      return;
    }
    if (myActiveService && !isAdmin) {
      notifyToast(
        'Une seule annonce de service active est autorisée par compte. Vous pouvez modifier votre annonce existante.',
        'info',
      );
      openEditForm(myActiveService);
      return;
    }
    resetForm();
    setFormOpen(true);
  };

  const openEditForm = (svc: ServiceListing) => {
    setEditingService(svc);
    setTitle(svc.title);
    setCategory(svc.category);
    setDescription(svc.description);
    setPhone(svc.phone);
    setCity(svc.city);
    setQuartier(svc.quartier || '');
    setPosterUrls(svc.posterUrls.slice(0, MAX_SERVICE_POSTERS));
    setPosterUrlDraft('');
    setFormOpen(true);
  };

  const handleUploadPoster = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_SERVICE_POSTERS - posterUrls.length;
    if (remaining <= 0) {
      notifyToast(`Maximum ${MAX_SERVICE_POSTERS} affiches autorisées dans une même fenêtre.`, 'error');
      return;
    }

    const toUpload = files.slice(0, remaining);
    if (files.length > remaining) {
      notifyToast(`Seules ${remaining} affiche(s) ajoutée(s) (limite : ${MAX_SERVICE_POSTERS} max).`, 'info');
    }

    setUploadingPoster(true);
    try {
      const added: string[] = [];
      for (const file of toUpload) {
        if (!file.type.startsWith('image/')) {
          notifyToast('Format non pris en charge : choisissez une image (JPG, PNG, WebP).', 'error');
          continue;
        }
        setUploadPercent(5);
        const result = await uploadMediaFile(file, (pct) => setUploadPercent(pct));
        if (!result.url || result.url.length > 300 || !isSafeMediaUrl(result.url)) {
          notifyToast('URL d’image trop longue ou invalide.', 'error');
          continue;
        }
        added.push(result.url);
      }
      if (added.length > 0) {
        setPosterUrls((prev) => [...prev, ...added].slice(0, MAX_SERVICE_POSTERS));
        notifyToast(`${added.length} affiche(s) ajoutée(s).`, 'success');
      }
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de téléverser l’affiche.'), 'error');
    } finally {
      setUploadingPoster(false);
      setUploadPercent(0);
    }
  };

  const handleAddPosterUrl = () => {
    if (posterUrls.length >= MAX_SERVICE_POSTERS) {
      notifyToast(`Maximum ${MAX_SERVICE_POSTERS} affiches autorisées dans une même fenêtre.`, 'error');
      return;
    }
    const trimmed = posterUrlDraft.trim();
    if (!trimmed) return;
    if (trimmed.length > 300 || !/^https?:\/\//i.test(trimmed) || !isSafeMediaUrl(trimmed)) {
      notifyToast('Veuillez saisir un lien d’image https:// valide (max 300 caractères).', 'error');
      return;
    }
    setPosterUrls((prev) => [...prev, trimmed].slice(0, MAX_SERVICE_POSTERS));
    setPosterUrlDraft('');
  };

  const handleRemovePoster = (idx: number) => {
    setPosterUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de publier.', 'info');
      return;
    }
    if (!editingService && isCommerceAccount) {
      notifyToast(
        'Votre compte est en catégorie COMMERCE et ne peut pas publier d’annonce de service.',
        'error',
      );
      return;
    }
    if (!editingService && myActiveService && !isAdmin) {
      notifyToast(
        'Une seule annonce de service active est autorisée par compte. Modifiez votre annonce existante.',
        'error',
      );
      openEditForm(myActiveService);
      return;
    }

    const cleanTitle = clampStr(title, 120);
    const cleanDesc = clampStr(description, 1200);
    const cleanPhone = clampStr(phone, 30);
    const cleanCity = clampStr(city, 80);
    const cleanQuartier = clampStr(quartier, 80);
    const cleanPosters = posterUrls
      .map((u) => u.trim())
      .filter((u) => u.length >= 1 && u.length <= 300 && isSafeMediaUrl(u))
      .slice(0, MAX_SERVICE_POSTERS);

    if (cleanTitle.length < 2) {
      notifyToast('Le titre du service doit contenir au moins 2 caractères.', 'error');
      return;
    }
    if (cleanDesc.length < 1) {
      notifyToast('Veuillez ajouter une description de votre service.', 'error');
      return;
    }
    if (cleanPhone.length < 4) {
      notifyToast('Veuillez saisir un numéro de téléphone valide.', 'error');
      return;
    }
    if (cleanCity.length < 1) {
      notifyToast('Veuillez indiquer la ville.', 'error');
      return;
    }
    if (cleanPosters.length === 0) {
      notifyToast('Ajoutez au moins 1 affiche (maximum 3) pour présenter votre service.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editingService) {
        const payload: Record<string, unknown> = {
          id: editingService.id,
          ownerId: editingService.ownerId,
          ownerName: clampStr(editingService.ownerName, 80) || 'Prestataire',
          title: cleanTitle,
          category,
          description: cleanDesc,
          phone: cleanPhone,
          city: cleanCity,
          posterUrls: cleanPosters,
          isActive: true,
          createdAt: editingService.createdAt,
          updatedAt: serverTimestamp(),
        };
        payload.quartier = cleanQuartier ? cleanQuartier : deleteField();
        await updateDoc(doc(db, 'services', editingService.id), payload);
        notifyToast('Service mis à jour avec succès.', 'success');
      } else {
        const serviceId = sanitizeId(`svc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
        const ownerName =
          clampStr(
            serviceAccount?.name || userProfile?.displayName || firebaseUser.displayName || 'Prestataire',
            80,
          ) || 'Prestataire';
        const payload: Record<string, unknown> = {
          id: serviceId,
          ownerId: firebaseUser.uid,
          ownerName,
          title: cleanTitle,
          category,
          description: cleanDesc,
          phone: cleanPhone,
          city: cleanCity,
          posterUrls: cleanPosters,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanQuartier) payload.quartier = cleanQuartier;
        await setDoc(doc(db, 'services', serviceId), payload);
        notifyToast('Service publié !', 'success');
      }
      resetForm();
      setFormOpen(false);
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’enregistrer le service.'), 'error');
      logFirestoreError(
        err,
        editingService ? OperationType.UPDATE : OperationType.CREATE,
        editingService ? `services/${editingService.id}` : 'services',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (svc: ServiceListing) => {
    if (!firebaseUser) return;
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail pour gérer vos annonces.', 'info');
      return;
    }
    try {
      await deleteDoc(doc(db, 'services', svc.id));
      notifyToast('Service supprimé.', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer ce service.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `services/${svc.id}`);
    }
  };

  const handleCopyPhone = async (svc: ServiceListing) => {
    try {
      await navigator.clipboard.writeText(svc.phone);
      setCopiedId(svc.id);
      notifyToast('Numéro copié !', 'success');
      window.setTimeout(() => setCopiedId((curr) => (curr === svc.id ? null : curr)), 2000);
    } catch {
      notifyToast(svc.phone, 'info');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 w-screen h-[100dvh] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Services (SVC)"
    >
      {/* Full-screen Header */}
      <header className="shrink-0 px-3 sm:px-6 py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (formOpen || accountOpen) {
                setFormOpen(false);
                setAccountOpen(false);
                resetForm();
              } else {
                onClose();
              }
            }}
            aria-label="Retour"
            className="min-h-[42px] min-w-[42px] px-2.5 rounded-full border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 inline-flex items-center justify-center gap-1.5 text-xs font-bold shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Retour</span>
          </button>
          <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Wrench className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base sm:text-xl font-extrabold truncate">Services</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                SVC
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
              1 annonce active par compte · jusqu’à 3 affiches
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!formOpen && !accountOpen && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!firebaseUser) {
                    setIsAuthModalOpen(true);
                    notifyToast('Connectez-vous pour gérer votre compte services.', 'info');
                    return;
                  }
                  if (isCommerceAccount) {
                    notifyToast('Compte COMMERCE : espace réservé à la catégorie SERVICES.', 'info');
                    return;
                  }
                  setAccountOpen(true);
                }}
                className="min-h-[40px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
              >
                <UserCog className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Compte services</span>
                <span className="sm:hidden">Compte</span>
              </button>
              {myActiveService && !isAdmin ? (
                <button
                  type="button"
                  onClick={() => openEditForm(myActiveService)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Modifier mon annonce</span>
                  <span className="sm:hidden">Modifier</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openCreateForm}
                  disabled={isCommerceAccount}
                  title={isCommerceAccount ? 'Compte COMMERCE : impossible de publier un service' : undefined}
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Publier un service</span>
                  <span className="sm:hidden">Ajouter</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {accountOpen ? (
            <div className="max-w-2xl mx-auto">
              <ServiceAccountCard
                onSaved={(acc) => {
                  setServiceAccount(acc);
                  setPhone(acc.phone);
                  setQuartier(acc.quartier);
                  if (acc.city) setCity(acc.city);
                }}
              />
            </div>
          ) : formOpen ? (
            <form onSubmit={handleSubmit} className="max-w-2xl mx-auto space-y-5">
              <div className="space-y-1">
                <h3 className="text-base font-bold">
                  {editingService ? 'Modifier le service' : 'Publier une nouvelle annonce de service'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Vous pouvez ajouter jusqu’à <strong>{MAX_SERVICE_POSTERS} affiches</strong> dans la même fenêtre avec une description claire.
                </p>
              </div>

              {/* 3-poster slots */}
              <div className="space-y-2.5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                    Affiches ({posterUrls.length}/{MAX_SERVICE_POSTERS})
                  </label>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Maximum {MAX_SERVICE_POSTERS} images
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {Array.from({ length: MAX_SERVICE_POSTERS }).map((_, slotIdx) => {
                    const url = posterUrls[slotIdx];
                    return (
                      <div
                        key={slotIdx}
                        className="relative aspect-[4/3] rounded-xl overflow-hidden border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-col items-center justify-center"
                      >
                        {url ? (
                          <>
                            <img
                              src={resolveMediaUrl(url)}
                              alt={`Affiche ${slotIdx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemovePoster(slotIdx)}
                              aria-label={`Retirer l'affiche ${slotIdx + 1}`}
                              className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-bold">
                              {slotIdx + 1}
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-medium">
                            Affiche {slotIdx + 1}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleUploadPoster}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingPoster || posterUrls.length >= MAX_SERVICE_POSTERS}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    {uploadingPoster ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Envoi {uploadPercent}%</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        <span>Choisir image(s)</span>
                      </>
                    )}
                  </button>

                  <div className="flex-1 flex gap-1.5 min-w-0">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={posterUrlDraft}
                        onChange={(e) => setPosterUrlDraft(e.target.value)}
                        disabled={posterUrls.length >= MAX_SERVICE_POSTERS}
                        placeholder="Ou coller un lien https://..."
                        className="w-full h-[40px] pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs disabled:opacity-50"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={posterUrls.length >= MAX_SERVICE_POSTERS || !posterUrlDraft.trim()}
                      onClick={handleAddPosterUrl}
                      className="h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-50 shrink-0"
                    >
                      Ajouter
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Titre du service *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Maçon expérimenté construction & rénovation"
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Catégorie *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ServiceCategory)}
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {SERVICE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Description *
                  </label>
                  <span className="text-[11px] text-slate-400 tabular-nums">{description.length}/1200</span>
                </div>
                <textarea
                  required
                  rows={4}
                  maxLength={1200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Décrivez vos prestations, disponibilités, zones d’intervention et tarifs indicatifs..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Téléphone *
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+221 77 000 00 00"
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Ville *
                  </label>
                  <input
                    type="text"
                    required
                    list="svc-cities-list"
                    maxLength={80}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Dakar"
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <datalist id="svc-cities-list">
                    {citySuggestions.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Quartier (optionnel)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={quartier}
                    onChange={(e) => setQuartier(e.target.value)}
                    placeholder="Ex: Médina, Yoff..."
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    resetForm();
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingPoster}
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingService ? 'Enregistrer' : 'Publier le service'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Filter & search controls */}
              <div className="flex flex-col md:flex-row md:items-center gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher un maçon, plombier, Canal+, électricien..."
                    className="w-full h-[42px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      selectedCategory === 'all'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Tous
                  </button>
                  {SERVICE_CATEGORIES.map((cat) => {
                    const Icon = getCategoryIcon(cat);
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{cat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Service grid */}
              {loading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                  <p className="text-xs font-medium">Chargement des services...</p>
                </div>
              ) : filteredServices.length === 0 ? (
                <div className="py-14 px-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 text-center space-y-3">
                  <Wrench className="w-9 h-9 text-slate-400 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Aucun service trouvé dans cette catégorie
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Publiez votre annonce (maçonnerie, plomberie, installation Canal+, ménage, électricité…) avec jusqu’à 3 affiches et une description.
                    </p>
                  </div>
                  {myActiveService && !isAdmin ? (
                    <button
                      type="button"
                      onClick={() => openEditForm(myActiveService)}
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-4 h-4" />
                      Modifier mon annonce
                    </button>
                  ) : !isCommerceAccount ? (
                    <button
                      type="button"
                      onClick={openCreateForm}
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      Publier un service
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {filteredServices.map((svc) => {
                    const Icon = getCategoryIcon(svc.category);
                    const canManage = Boolean(firebaseUser && (svc.ownerId === firebaseUser.uid || isAdmin));
                    const safeTel = svc.phone.replace(/[^\d+]/g, '');
                    return (
                      <article
                        key={svc.id}
                        className="relative flex flex-col h-full min-h-[380px] sm:min-h-[420px] bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-transform hover:-translate-y-0.5"
                      >
                        {/* Provider Header */}
                        <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 py-3 shrink-0 bg-gradient-to-b from-black/55 to-transparent pointer-events-none">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-emerald-600/85 border border-white/35 text-white flex items-center justify-center shrink-0 shadow-sm backdrop-blur-sm">
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold truncate text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                                {svc.ownerName}
                              </p>
                              <div className="text-[11px] flex items-center gap-1.5 truncate text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                                <span className="truncate">{svc.category}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">
                                  {svc.quartier ? `${svc.quartier}, ` : ''}
                                  {svc.city}
                                </span>
                              </div>
                            </div>
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto">
                              <button
                                type="button"
                                onClick={() => openEditForm(svc)}
                                aria-label="Modifier ce service"
                                className="glass-icon-btn-dark h-8 w-8"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(svc)}
                                aria-label="Supprimer ce service"
                                className="glass-icon-btn-dark h-8 w-8 hover:!bg-rose-600/85"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Full-Bleed Poster Background */}
                        <div className="absolute inset-0 w-full h-full z-0 bg-slate-950 overflow-hidden">
                          <ServicePosterWindow posters={svc.posterUrls} title={svc.title} />
                          <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />
                        </div>

                        {/* Transparent Overlay Content */}
                        <div className="relative z-10 mt-auto p-4 pt-6 flex flex-col justify-end gap-2.5 pointer-events-none">
                          <div className="space-y-1">
                            <h3 className="text-sm sm:text-base font-bold leading-snug line-clamp-2 text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_2px_10px_rgba(0,0,0,0.8)]">
                              {svc.title}
                            </h3>
                            <p className="text-xs leading-relaxed line-clamp-2 text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_2px_8px_rgba(0,0,0,0.75)]">
                              {svc.description}
                            </p>
                            <div className="flex items-center gap-3 text-[11px] pt-0.5 text-white/85 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]">
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
                                <span className="truncate">
                                  {svc.quartier ? `${svc.quartier}, ` : ''}
                                  {svc.city}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 shrink-0">
                                <Clock className="w-3 h-3" />
                                {formatRelativeDate(svc.createdAt)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2.5 border-t border-white/25 pointer-events-auto">
                            <a
                              href={`tel:${safeTel}`}
                              className="flex-1 min-h-[38px] px-3 rounded-full bg-emerald-600/90 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 backdrop-blur-md border border-white/20 shadow-md transition-colors"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>Appeler</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(svc)}
                              className="glass-icon-btn-dark min-h-[38px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                              title={svc.phone}
                            >
                              {copiedId === svc.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-300" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span className="tabular-nums">{svc.phone}</span>
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
    </div>
  );
}
