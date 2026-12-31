import React, { useEffect, useState } from 'react';
import { Check, Smartphone, Store } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import { clampStr, getFriendlyErrorMessage } from '../utils/format';
import {
  REGION_NAMES,
  getCommunes,
  getCoordsForLocation,
  getDepartments,
  getQuartiers,
  inferRegionFromCity,
} from '../data/senegalLocations';
import { hashPhoneSha256 } from '../utils/contactMatch';
import { isSafeWaveUrl, isValidWavePhone } from '../utils/wave';

export function ShopSettingsCard() {
  const { myShop, firebaseUser, canPublish, notifyToast } = useApp();

  const [shopName, setShopName] = useState(myShop?.name || '');
  const [shopDesc, setShopDesc] = useState(myShop?.description || '');
  const [shopPhone, setShopPhone] = useState(myShop?.phone || '');
  const [shopWavePhone, setShopWavePhone] = useState(myShop?.wavePhone || '');
  const [shopWaveUrl, setShopWaveUrl] = useState(myShop?.waveBusinessUrl || '');
  const [shopCity, setShopCity] = useState(myShop?.city || '');
  const [shopRegion, setShopRegion] = useState(
    myShop?.region || inferRegionFromCity(myShop?.city) || 'Dakar',
  );
  const [shopDepartment, setShopDepartment] = useState(myShop?.department || '');
  const [shopCommune, setShopCommune] = useState(myShop?.commune || myShop?.city || '');
  const [shopQuartier, setShopQuartier] = useState(myShop?.quartier || '');
  const [savingShop, setSavingShop] = useState(false);

  useEffect(() => {
    if (myShop) {
      setShopName(myShop.name || '');
      setShopDesc(myShop.description || '');
      setShopPhone(myShop.phone || '');
      setShopWavePhone(myShop.wavePhone || '');
      setShopWaveUrl(myShop.waveBusinessUrl || '');
      setShopCity(myShop.city || '');
      const inferredRegion = myShop.region || inferRegionFromCity(myShop.city) || 'Dakar';
      setShopRegion(inferredRegion);
      const depts = getDepartments(inferredRegion);
      setShopDepartment(myShop.department || depts[0] || '');
      setShopCommune(myShop.commune || myShop.city || '');
      setShopQuartier(myShop.quartier || '');
    }
  }, [myShop]);

  if (!canPublish || !myShop || !firebaseUser) {
    return null;
  }

  const shopDepartments = getDepartments(shopRegion);
  const shopCommunes = getCommunes(shopRegion, shopDepartment);
  const shopQuartiers = getQuartiers(shopRegion, shopDepartment, shopCommune);

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier votre boutique.', 'info');
      return;
    }
    const cleanName = clampStr(shopName || myShop.name, 80);
    if (cleanName.length < 2) {
      notifyToast('Le nom de la boutique doit contenir au moins 2 caractères.', 'error');
      return;
    }
    const cleanWavePhone = clampStr(shopWavePhone, 30);
    if (cleanWavePhone && !isValidWavePhone(cleanWavePhone)) {
      notifyToast('Veuillez saisir un numéro Wave valide (au moins 7 chiffres).', 'error');
      return;
    }
    const cleanWaveUrl = clampStr(shopWaveUrl, 300);
    if (cleanWaveUrl && !isSafeWaveUrl(cleanWaveUrl)) {
      notifyToast('Le lien Wave doit commencer par https:// et appartenir à wave.com.', 'error');
      return;
    }
    setSavingShop(true);
    try {
      const cleanPhone = clampStr(shopPhone, 30);
      const phoneHash = cleanPhone ? await hashPhoneSha256(cleanPhone) : '';
      const resolvedCity =
        clampStr(shopCommune || shopCity || shopRegion, 80) || myShop.city || 'Dakar';
      const coords = getCoordsForLocation({
        region: shopRegion,
        department: shopDepartment,
        commune: shopCommune,
        city: resolvedCity,
      });
      await updateDoc(doc(db, 'shops', myShop.id), {
        name: cleanName,
        description: clampStr(shopDesc, 600),
        phone: cleanPhone,
        wavePhone: cleanWavePhone,
        waveBusinessUrl: cleanWaveUrl,
        ...(phoneHash ? { phoneHash } : {}),
        city: resolvedCity,
        region: clampStr(shopRegion, 80),
        department: clampStr(shopDepartment, 80),
        commune: clampStr(shopCommune || resolvedCity, 80),
        quartier: clampStr(shopQuartier, 80),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        updatedAt: serverTimestamp(),
      });
      notifyToast('Paramètres et localisation de la boutique enregistrés', 'success');
    } catch (err) {
      notifyToast(getFriendlyErrorMessage(err, 'Impossible de mettre à jour la boutique.'), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${myShop.id}`);
    } finally {
      setSavingShop(false);
    }
  };

  return (
    <form
      onSubmit={handleSaveShop}
      className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
    >
      <div className="flex items-center gap-2">
        <Store className="w-4 h-4 text-emerald-600" />
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Paramètres de ma boutique
        </h3>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          type="text"
          value={shopName}
          onChange={(e) => setShopName(e.target.value)}
          placeholder="Nom de boutique"
          className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        />
        <input
          type="tel"
          value={shopPhone}
          onChange={(e) => setShopPhone(e.target.value)}
          placeholder="Téléphone"
          className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        />
      </div>
      <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-sky-900 dark:text-sky-200">
          <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
          <span>Paiement Wave (reçu directement sur votre numéro)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="tel"
            value={shopWavePhone}
            onChange={(e) => setShopWavePhone(e.target.value)}
            placeholder="Numéro Wave (sinon numéro téléphone)"
            aria-label="Numéro Wave de la boutique"
            className="px-3 py-2 text-sm rounded-xl border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-950"
          />
          <input
            type="url"
            value={shopWaveUrl}
            onChange={(e) => setShopWaveUrl(e.target.value)}
            placeholder="Lien Wave Business (optionnel)"
            aria-label="Lien Wave Business de la boutique"
            className="px-3 py-2 text-sm rounded-xl border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-950"
          />
        </div>
        <p className="text-[11px] text-sky-800/80 dark:text-sky-300/80">
          Si le numéro Wave est vide, vos clients verront votre numéro de téléphone principal.
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <select
          value={shopRegion}
          onChange={(e) => {
            const r = e.target.value;
            setShopRegion(r);
            const d = getDepartments(r)[0] || '';
            setShopDepartment(d);
            const c = getCommunes(r, d)[0] || '';
            setShopCommune(c);
            setShopCity(c || r);
            setShopQuartier(getQuartiers(r, d, c)[0] || '');
          }}
          aria-label="Région de la boutique"
          className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          {REGION_NAMES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          value={shopDepartment}
          onChange={(e) => {
            const d = e.target.value;
            setShopDepartment(d);
            const c = getCommunes(shopRegion, d)[0] || '';
            setShopCommune(c);
            setShopCity(c || shopRegion);
            setShopQuartier(getQuartiers(shopRegion, d, c)[0] || '');
          }}
          aria-label="Département de la boutique"
          className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          {shopDepartments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={shopCommune}
          onChange={(e) => {
            const c = e.target.value;
            setShopCommune(c);
            setShopCity(c);
            setShopQuartier(getQuartiers(shopRegion, shopDepartment, c)[0] || '');
          }}
          aria-label="Commune de la boutique"
          className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          {shopCommunes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={shopQuartier}
          onChange={(e) => setShopQuartier(e.target.value)}
          aria-label="Quartier de la boutique"
          className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          {shopQuartiers.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>
      </div>
      <textarea
        rows={2}
        value={shopDesc}
        onChange={(e) => setShopDesc(e.target.value)}
        placeholder="Description"
        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
      />
      <button
        type="submit"
        disabled={savingShop}
        className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
      >
        <Check className="w-3.5 h-3.5" />
        {savingShop ? 'Enregistrement...' : 'Mettre à jour la boutique'}
      </button>
    </form>
  );
}
