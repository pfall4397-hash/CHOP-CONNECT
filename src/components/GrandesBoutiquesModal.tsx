import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Search,
  Building2,
  MapPin,
  Phone,
  Globe,
  Clock,
  Trash2,
  Pencil,
  Upload,
  ArrowLeft,
  Loader2,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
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
  GRANDE_BOUTIQUE_CATEGORIES,
  type GrandeBoutique,
  type GrandeBoutiqueCategory,
} from '../types/shopconnect';
import { getMajorMarketCities } from '../data/senegalLocations';
import {
  clampStr,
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

function isSafeExternalUrl(url?: string): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

interface GrandesBoutiquesModalProps {
  open: boolean;
  onClose: () => void;
}

export function GrandesBoutiquesModal({ open, onClose }: GrandesBoutiquesModalProps) {
  const { firebaseUser, isAdmin, notifyToast, uploadMediaFile } = useApp();

  const [stores, setStores] = useState<GrandeBoutique[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<'all' | GrandeBoutiqueCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<GrandeBoutique | null>(null);

  // Admin-only form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<GrandeBoutiqueCategory>('Supermarché');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('Dakar');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [uploadingField, setUploadingField] = useState<'logo' | 'banner' | null>(null);
  const [saving, setSaving] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const citySuggestions = useMemo(() => getMajorMarketCities(), []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (formOpen) {
          setFormOpen(false);
          setEditingStore(null);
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
  }, [open, formOpen, onClose]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    let active = true;
    let unsubCurrent: (() => void) | null = null;

    const indexedQ = query(
      collection(db, 'grandesBoutiques'),
      where('isActive', '==', true),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const fallbackQ = query(
      collection(db, 'grandesBoutiques'),
      where('isActive', '==', true),
      limit(60),
    );

    const handleDocs = (docs: GrandeBoutique[]) => {
      const sorted = [...docs].sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
      setStores(sorted);
      setLoading(false);
    };

    unsubCurrent = onSnapshot(
      indexedQ,
      (snap) => {
        if (!active) return;
        handleDocs(snap.docs.map((d) => ({ ...(d.data() as GrandeBoutique), id: d.id })));
      },
      (err) => {
        if (!active) return;
        if ((err as { code?: string }).code === 'failed-precondition') {
          unsubCurrent = onSnapshot(
            fallbackQ,
            (snap) => {
              if (!active) return;
              handleDocs(snap.docs.map((d) => ({ ...(d.data() as GrandeBoutique), id: d.id })));
            },
            (fallbackErr) => {
              if (!active) return;
              setLoading(false);
              logFirestoreError(fallbackErr, OperationType.LIST, 'grandesBoutiques');
            },
          );
          return;
        }
        setLoading(false);
        logFirestoreError(err, OperationType.LIST, 'grandesBoutiques');
      },
    );

    return () => {
      active = false;
      unsubCurrent?.();
    };
  }, [open]);

  const filteredStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stores.filter((st) => {
      if (selectedCategory !== 'all' && st.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.description.toLowerCase().includes(q) ||
        st.category.toLowerCase().includes(q) ||
        st.city.toLowerCase().includes(q) ||
        (st.address || '').toLowerCase().includes(q)
      );
    });
  }, [stores, selectedCategory, searchQuery]);

  const resetForm = () => {
    setEditingStore(null);
    setName('');
    setCategory('Supermarché');
    setDescription('');
    setCity('Dakar');
    setAddress('');
    setPhone('');
    setWebsiteUrl('');
    setOpeningHours('');
    setLogoUrl('');
    setBannerUrl('');
  };

  const openCreateForm = () => {
    if (!isAdmin) {
      notifyToast('Seul l’administrateur peut ajouter une grande boutique (LGB).', 'error');
      return;
    }
    resetForm();
    setFormOpen(true);
  };

  const openEditForm = (st: GrandeBoutique) => {
    if (!isAdmin) return;
    setEditingStore(st);
    setName(st.name);
    setCategory(st.category);
    setDescription(st.description);
    setCity(st.city);
    setAddress(st.address || '');
    setPhone(st.phone || '');
    setWebsiteUrl(st.websiteUrl || '');
    setOpeningHours(st.openingHours || '');
    setLogoUrl(st.logoUrl || '');
    setBannerUrl(st.bannerUrl || '');
    setFormOpen(true);
  };

  const handleUploadImage = async (
    field: 'logo' | 'banner',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notifyToast('Veuillez choisir une image (JPG, PNG, WebP).', 'error');
      return;
    }
    setUploadingField(field);
    try {
      const result = await uploadMediaFile(file);
      if (!result.url || result.url.length > 300 || !isSafeMediaUrl(result.url)) {
        notifyToast('URL d’image trop longue ou invalide.', 'error');
        return;
      }
      if (field === 'logo') setLogoUrl(result.url);
      else setBannerUrl(result.url);
      notifyToast(field === 'logo' ? 'Logo importé.' : 'Bannière importée.', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Échec du téléversement.'), 'error');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !isAdmin) {
      notifyToast('Action réservée à l’administrateur.', 'error');
      return;
    }

    const cleanName = clampStr(name, 100);
    const cleanDesc = clampStr(description, 1200);
    const cleanCity = clampStr(city, 80);
    const cleanAddress = clampStr(address, 200);
    const cleanPhone = clampStr(phone, 30);
    const cleanWebsite = clampStr(websiteUrl, 300);
    const cleanHours = clampStr(openingHours, 100);
    const cleanLogo = clampStr(logoUrl, 300);
    const cleanBanner = clampStr(bannerUrl, 300);

    if (cleanName.length < 2) {
      notifyToast('Le nom de la boutique doit contenir au moins 2 caractères.', 'error');
      return;
    }
    if (cleanDesc.length < 1) {
      notifyToast('Veuillez saisir une description.', 'error');
      return;
    }
    if (cleanCity.length < 1) {
      notifyToast('Veuillez saisir la ville.', 'error');
      return;
    }
    if (cleanWebsite && !isSafeExternalUrl(cleanWebsite)) {
      notifyToast('Le lien du site web doit commencer par https:// ou http://.', 'error');
      return;
    }
    if (cleanLogo && !isSafeMediaUrl(cleanLogo)) {
      notifyToast('Lien du logo invalide.', 'error');
      return;
    }
    if (cleanBanner && !isSafeMediaUrl(cleanBanner)) {
      notifyToast('Lien de la bannière invalide.', 'error');
      return;
    }

    setSaving(true);
    try {
      const storeId =
        editingStore?.id ||
        sanitizeId(`lgb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const payload: Record<string, unknown> = {
        id: storeId,
        name: cleanName,
        category,
        description: cleanDesc,
        city: cleanCity,
        isActive: true,
        createdBy: editingStore ? editingStore.createdBy : firebaseUser.uid,
        createdAt: editingStore ? editingStore.createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (editingStore) {
        payload.logoUrl = cleanLogo ? cleanLogo : deleteField();
        payload.bannerUrl = cleanBanner ? cleanBanner : deleteField();
        payload.websiteUrl = cleanWebsite ? cleanWebsite : deleteField();
        payload.phone = cleanPhone ? cleanPhone : deleteField();
        payload.address = cleanAddress ? cleanAddress : deleteField();
        payload.openingHours = cleanHours ? cleanHours : deleteField();
        await updateDoc(doc(db, 'grandesBoutiques', editingStore.id), payload);
        notifyToast('Grande boutique mise à jour.', 'success');
      } else {
        if (cleanLogo) payload.logoUrl = cleanLogo;
        if (cleanBanner) payload.bannerUrl = cleanBanner;
        if (cleanWebsite) payload.websiteUrl = cleanWebsite;
        if (cleanPhone) payload.phone = cleanPhone;
        if (cleanAddress) payload.address = cleanAddress;
        if (cleanHours) payload.openingHours = cleanHours;
        await setDoc(doc(db, 'grandesBoutiques', storeId), payload);
        notifyToast('Grande boutique ajoutée (LGB).', 'success');
      }
      resetForm();
      setFormOpen(false);
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible d’enregistrer la boutique.'), 'error');
      logFirestoreError(
        err,
        editingStore ? OperationType.UPDATE : OperationType.CREATE,
        editingStore ? `grandesBoutiques/${editingStore.id}` : 'grandesBoutiques',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (st: GrandeBoutique) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'grandesBoutiques', st.id));
      notifyToast('Grande boutique supprimée.', 'info');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de supprimer la boutique.'), 'error');
      logFirestoreError(err, OperationType.DELETE, `grandesBoutiques/${st.id}`);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Les grandes boutiques (LGB)"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-6xl h-[94vh] sm:h-[90vh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-500/12 via-transparent to-orange-500/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg sm:text-xl font-extrabold truncate">
                  Les grandes boutiques
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  LGB
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Grandes enseignes au Sénégal (Auchan, McDonald’s…) · Ajout réservé à l’administrateur
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin &&
              (!formOpen ? (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="min-h-[38px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Ajouter une boutique</span>
                  <span className="sm:hidden">Ajouter</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    resetForm();
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Retour
                </button>
              ))}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer Les grandes boutiques"
              className="h-9 w-9 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {formOpen && isAdmin ? (
            <form onSubmit={handleSubmit} className="max-w-2xl mx-auto space-y-5">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2.5 text-xs font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {editingStore
                    ? 'Modification administrateur d’une grande boutique (LGB)'
                    : 'Ajout administrateur d’une grande enseigne au Sénégal (LGB)'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nom de l’enseigne *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Auchan Sénégal, McDonald's..."
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Catégorie *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as GrandeBoutiqueCategory)}
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {GRANDE_BOUTIQUE_CATEGORIES.map((cat) => (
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
                  rows={3}
                  maxLength={1200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Présentation de l’enseigne, services disponibles au Sénégal..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Logo (URL ou import)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      maxLength={300}
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 min-w-0 h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleUploadImage('logo', e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingField !== null}
                      onClick={() => logoInputRef.current?.click()}
                      className="h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-semibold shrink-0 disabled:opacity-50"
                    >
                      {uploadingField === 'logo' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Bannière (URL ou import)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      maxLength={300}
                      value={bannerUrl}
                      onChange={(e) => setBannerUrl(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 min-w-0 h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleUploadImage('banner', e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingField !== null}
                      onClick={() => bannerInputRef.current?.click()}
                      className="h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-semibold shrink-0 disabled:opacity-50"
                    >
                      {uploadingField === 'banner' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Ville *
                  </label>
                  <input
                    type="text"
                    required
                    list="lgb-cities-list"
                    maxLength={80}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Dakar"
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <datalist id="lgb-cities-list">
                    {citySuggestions.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Adresse / Zone
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Ex: Plateau, Sea Plaza, VDN..."
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Téléphone
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+221 33 000 00 00"
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Horaires
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={openingHours}
                    onChange={(e) => setOpeningHours(e.target.value)}
                    placeholder="Ex: 08h00 – 22h00"
                    className="w-full h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Site web
                  </label>
                  <input
                    type="url"
                    maxLength={300}
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://..."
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
                  disabled={saving || uploadingField !== null}
                  className="min-h-[42px] px-5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingStore ? 'Enregistrer' : 'Ajouter la boutique'}</span>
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
                    placeholder="Rechercher Auchan, McDonald’s, ville..."
                    className="w-full h-[42px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      selectedCategory === 'all'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Toutes
                  </button>
                  {GRANDE_BOUTIQUE_CATEGORIES.map((cat) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Stores grid */}
              {loading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
                  <p className="text-xs font-medium">Chargement des grandes boutiques...</p>
                </div>
              ) : filteredStores.length === 0 ? (
                <div className="py-14 px-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 text-center space-y-3">
                  <Building2 className="w-9 h-9 text-slate-400 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Aucune grande boutique enregistrée pour le moment
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Cet espace répertorie les grandes enseignes au Sénégal (Auchan, McDonald’s, etc.). Seul l’administrateur peut en ajouter.
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={openCreateForm}
                      className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      Ajouter une boutique (LGB)
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {filteredStores.map((st) => {
                    const safeTel = st.phone ? st.phone.replace(/[^\d+]/g, '') : '';
                    const initials = st.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase();
                    return (
                      <article
                        key={st.id}
                        className="relative flex flex-col h-full min-h-[380px] sm:min-h-[420px] bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-transform hover:-translate-y-0.5"
                      >
                        {/* Store Header */}
                        <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 py-3 shrink-0 bg-gradient-to-b from-black/55 to-transparent pointer-events-none">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full border border-white/40 bg-white dark:bg-slate-800 shadow-sm overflow-hidden flex items-center justify-center shrink-0">
                              {st.logoUrl ? (
                                <img
                                  src={resolveMediaUrl(st.logoUrl)}
                                  alt={`Logo ${st.name}`}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="font-display text-xs font-black text-amber-600">
                                  {initials || 'LG'}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h3 className="text-xs sm:text-sm font-bold truncate text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                                  {st.name}
                                </h3>
                                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-amber-400 drop-shadow-sm" />
                              </div>
                              <div className="text-[11px] flex items-center gap-1.5 truncate text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                                <span className="truncate">{st.category}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{st.city}</span>
                              </div>
                            </div>
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto">
                              <button
                                type="button"
                                onClick={() => openEditForm(st)}
                                aria-label="Modifier la boutique"
                                className="glass-icon-btn-dark h-8 w-8"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(st)}
                                aria-label="Supprimer la boutique"
                                className="glass-icon-btn-dark h-8 w-8 hover:!bg-rose-600/85"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Full-Bleed Banner Background */}
                        <div className="absolute inset-0 w-full h-full z-0 bg-gradient-to-br from-amber-900 via-slate-900 to-slate-950 overflow-hidden">
                          {st.bannerUrl && (
                            <img
                              src={resolveMediaUrl(st.bannerUrl)}
                              alt={st.name}
                              loading="lazy"
                              className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                            />
                          )}
                          <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />
                        </div>

                        {/* Transparent Overlay Content */}
                        <div className="relative z-10 mt-auto p-4 pt-6 flex flex-col justify-end gap-2.5 pointer-events-none">
                          <div className="space-y-1">
                            <p className="text-xs sm:text-sm leading-relaxed line-clamp-3 text-white/95 [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_2px_8px_rgba(0,0,0,0.75)]">
                              {st.description}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] pt-0.5 text-white/85 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]">
                              <span className="inline-flex items-center gap-1 truncate max-w-full">
                                <MapPin className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                                <span className="truncate">
                                  {st.address ? `${st.address} · ` : ''}
                                  {st.city}
                                </span>
                              </span>
                              {st.openingHours && (
                                <span className="inline-flex items-center gap-1 truncate max-w-full">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{st.openingHours}</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {(safeTel || isSafeExternalUrl(st.websiteUrl)) && (
                            <div className="flex items-center gap-2 pt-2.5 border-t border-white/25 pointer-events-auto">
                              {safeTel && (
                                <a
                                  href={`tel:${safeTel}`}
                                  className="flex-1 min-h-[38px] px-3 rounded-full bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 backdrop-blur-md border border-white/20 shadow-md transition-colors"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                  <span>Appeler</span>
                                </a>
                              )}
                              {isSafeExternalUrl(st.websiteUrl) && (
                                <a
                                  href={st.websiteUrl!.trim()}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="glass-icon-btn-dark flex-1 min-h-[38px] px-3 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                                >
                                  <Globe className="w-3.5 h-3.5" />
                                  <span>Site web</span>
                                  <ExternalLink className="w-3 h-3 opacity-80" />
                                </a>
                              )}
                            </div>
                          )}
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
    </div>
  );
}
