import React, { useEffect, useState } from 'react';
import { Check, Smartphone, Store } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import { clampStr, getFriendlyErrorMessage } from '../utils/format';
import { getCoordsForLocation, inferRegionFromCity } from '../data/senegalLocations';
import { hashPhoneSha256 } from '../utils/contactMatch';
import { isSafeWaveUrl, isValidWavePhone } from '../utils/wave';
import { SmartLocationPicker } from './SmartLocationPicker';
import {
  loadSavedSmartLocation,
  saveSmartLocation,
  type SmartLocationValue,
} from '../utils/reverseGeocode';

export function ShopSettingsCard() {
  const { myShop, firebaseUser, canPublish, notifyToast } = useApp();

  const [shopName, setShopName] = useState(myShop?.name || '');
  const [shopDesc, setShopDesc] = useState(myShop?.description || '');
  const [shopPhone, setShopPhone] = useState(myShop?.phone || '');
  const [shopWavePhone, setShopWavePhone] = useState(myShop?.wavePhone || '');
  const [shopWaveUrl, setShopWaveUrl] = useState(myShop?.waveBusinessUrl || '');
  const [location, setLocation] = useState<SmartLocationValue>(() => {
    const saved = loadSavedSmartLocation(firebaseUser?.uid);
    return {
      country: myShop?.country || saved?.country || '',
      region: myShop?.region || saved?.region || inferRegionFromCity(myShop?.city) || '',
      department: myShop?.department || saved?.department || '',
      commune: myShop?.commune || myShop?.city || saved?.commune || '',
      quartier: myShop?.quartier || saved?.quartier || '',
      city: myShop?.city || saved?.city || '',
      lat: typeof myShop?.lat === 'number' ? myShop.lat : saved?.lat,
      lng: typeof myShop?.lng === 'number' ? myShop.lng : saved?.lng,
    };
  });
  const [savingShop, setSavingShop] = useState(false);

  useEffect(() => {
    if (myShop) {
      setShopName(myShop.name || '');
      setShopDesc(myShop.description || '');
      setShopPhone(myShop.phone || '');
      setShopWavePhone(myShop.wavePhone || '');
      setShopWaveUrl(myShop.waveBusinessUrl || '');
      setLocation((prev) => ({
        country: myShop.country ?? prev.country,
        region: myShop.region || inferRegionFromCity(myShop.city) || prev.region,
        department: myShop.department ?? prev.department,
        commune: myShop.commune || myShop.city || prev.commune,
        quartier: myShop.quartier ?? prev.quartier,
        city: myShop.city || prev.city,
        lat: typeof myShop.lat === 'number' ? myShop.lat : prev.lat,
        lng: typeof myShop.lng === 'number' ? myShop.lng : prev.lng,
      }));
    }
  }, [myShop]);

  if (!canPublish || !myShop || !firebaseUser) {
    return null;
  }

  const persistShopLocation = async (loc: SmartLocationValue) => {
    if (!firebaseUser.emailVerified) {
      notifyToast('Veuillez vérifier votre e-mail avant de modifier votre boutique.', 'info');
      return;
    }
    const resolvedCity =
      clampStr(loc.commune || loc.city || loc.region, 80) || myShop.city || 'Dakar';
    const coords =
      typeof loc.lat === 'number' && typeof loc.lng === 'number'
        ? { lat: Number(loc.lat.toFixed(6)), lng: Number(loc.lng.toFixed(6)) }
        : getCoordsForLocation({
            region: loc.region,
            department: loc.department,
            commune: loc.commune,
            city: resolvedCity,
          });
    saveSmartLocation({ ...loc, city: resolvedCity }, firebaseUser.uid);
    await updateDoc(doc(db, 'shops', myShop.id), {
      country: clampStr(loc.country, 80),
      city: resolvedCity,
      region: clampStr(loc.region, 80),
      department: clampStr(loc.department, 80),
      commune: clampStr(loc.commune || resolvedCity, 80),
      quartier: clampStr(loc.quartier, 80),
      ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      updatedAt: serverTimestamp(),
    });
    notifyToast('Localisation de la boutique enregistrée', 'success');
  };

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
        clampStr(location.commune || location.city || location.region, 80) || myShop.city || 'Dakar';
      const coords =
        typeof location.lat === 'number' && typeof location.lng === 'number'
          ? { lat: Number(location.lat.toFixed(6)), lng: Number(location.lng.toFixed(6)) }
          : getCoordsForLocation({
              region: location.region,
              department: location.department,
              commune: location.commune,
              city: resolvedCity,
            });
      saveSmartLocation({ ...location, city: resolvedCity }, firebaseUser.uid);
      await updateDoc(doc(db, 'shops', myShop.id), {
        name: cleanName,
        description: clampStr(shopDesc, 600),
        phone: cleanPhone,
        wavePhone: cleanWavePhone,
        waveBusinessUrl: cleanWaveUrl,
        ...(phoneHash ? { phoneHash } : {}),
        country: clampStr(location.country, 80),
        city: resolvedCity,
        region: clampStr(location.region, 80),
        department: clampStr(location.department, 80),
        commune: clampStr(location.commune || resolvedCity, 80),
        quartier: clampStr(location.quartier, 80),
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

      <SmartLocationPicker
        userId={firebaseUser.uid}
        title="Localisation de la boutique"
        value={location}
        onChange={setLocation}
        onSave={persistShopLocation}
      />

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
