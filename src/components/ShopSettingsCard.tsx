import React, { useEffect, useState } from 'react';
import { Check, Store } from 'lucide-react';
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

export function ShopSettingsCard() {
  const { myShop, firebaseUser, canPublish, notifyToast } = useApp();

  const [shopName, setShopName] = useState(myShop?.name || '');
  const [shopDesc, setShopDesc] = useState(myShop?.description || '');
  const [shopPhone, setShopPhone] = useState(myShop?.phone || '');
  const [shopCity, setShopCity] = useState(myShop?.city || '');
  const [shopRegion, setShopRegion] = useState(
    myShop?.region || inferRegionFromCity(myShop?.city) || 'Dakar',
  );
  const [shopDepartment, setShopDepartment] = useState(myShop?.department || '');
  const [shopCommune, setShopCommune] = useState(myShop?.commune || myShop?.city || '');
  const [shopQuartier, setShopQuartier] = useState(myShop?.quartier || '');
  const [shopWaveUrl, setShopWaveUrl] = useState(myShop?.waveBusinessUrl || '');
  const [savingShop, setSavingShop] = useState(false);

  useEffect(() => {
    if (myShop) {
      setShopName(myShop.name || '');
      setShopDesc(myShop.description || '');
      setShopPhone(myShop.phone || '');
      setShopCity(myShop.city || '');
      const inferredRegion = myShop.region || inferRegionFromCity(myShop.city) || 'Dakar';
      setShopRegion(inferredRegion);
      const depts = getDepartments(inferredRegion);
      setShopDepartment(myShop.department || depts[0] || '');
      setShopCommune(myShop.commune || myShop.city || '');
      setShopQuartier(myShop.quartier || '');
      setShopWaveUrl(myShop.waveBusinessUrl || '');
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
    const cleanWaveUrl = clampStr(shopWaveUrl, 300);
    if (cleanWaveUrl) {
      try {
        const parsed = new URL(cleanWaveUrl);
        if (
          parsed.protocol !== 'https:' ||
          (parsed.hostname !== 'pay.wave.com' && parsed.hostname !== 'checkout.wave.com')
        ) {
          notifyToast('Le lien Wave Business doit commencer par https://pay.wave.com/', 'error');
          return;
        }
      } catch {
        notifyToast('Lien Wave Business invalide (ex : https://pay.wave.com/m/boutique)', 'error');
        return;
      }
    }
    const cleanName = clampStr(shopName || myShop.name, 80);
    if (cleanName.length < 2) {
      notifyToast('Le nom de la boutique doit contenir au moins 2 caractères.', 'error');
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
        ...(phoneHash ? { phoneHash } : {}),
        city: resolvedCity,
        region: clampStr(shopRegion, 80),
        department: clampStr(shopDepartment, 80),
        commune: clampStr(shopCommune || resolvedCity, 80),
        quartier: clampStr(shopQuartier, 80),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        waveBusinessUrl: cleanWaveUrl,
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
      <div>
        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
          Lien marchand Wave Business (optionnel)
        </label>
        <input
          type="url"
          value={shopWaveUrl}
          onChange={(e) => setShopWaveUrl(e.target.value)}
          placeholder="https://pay.wave.com/m/votre-boutique"
          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        />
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
