import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  LocateFixed,
  Loader2,
  MapPin,
  PencilLine,
} from 'lucide-react';
import {
  detectCurrentLocation,
  formatLocationSummary,
  normalizeSmartLocation,
  saveSmartLocation,
  type SmartLocationValue,
} from '../utils/reverseGeocode';

interface SmartLocationPickerProps {
  value: SmartLocationValue;
  onChange: (next: SmartLocationValue) => void;
  onSave?: (loc: SmartLocationValue) => Promise<void> | void;
  userId?: string;
  title?: string;
  compact?: boolean;
  saveLabel?: string;
  saving?: boolean;
  className?: string;
}

export function SmartLocationPicker({
  value,
  onChange,
  onSave,
  userId,
  title = 'Localisation intelligente',
  compact = false,
  saveLabel = 'Enregistrer ma localisation',
  saving = false,
  className = '',
}: SmartLocationPickerProps) {
  const [detecting, setDetecting] = useState(false);
  const [savingLocal, setSavingLocal] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [detectedPendingValidation, setDetectedPendingValidation] = useState(false);

  const hasCoords = typeof value.lat === 'number' && typeof value.lng === 'number';
  const summary = formatLocationSummary(value);
  const [showFields, setShowFields] = useState<boolean>(
    () => !compact || Boolean(value.country || value.region || value.commune || value.quartier || hasCoords),
  );

  const handleDetect = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setDetecting(true);
    try {
      const { location, reverseGeocoded } = await detectCurrentLocation();
      const merged = normalizeSmartLocation({
        country: location.country || value.country,
        region: location.region || value.region,
        department: location.department || value.department,
        commune: location.commune || value.commune,
        quartier: location.quartier || value.quartier,
        city: location.city || location.commune || location.region || value.city,
        address: location.address || value.address,
        lat: location.lat,
        lng: location.lng,
      });
      onChange(merged);
      setShowFields(true);
      setDetectedPendingValidation(true);
      if (reverseGeocoded && (merged.country || merged.region || merged.commune || merged.quartier)) {
        setStatusMsg(
          'Position détectée. Vérifiez ou corrigez les informations ci-dessous avant d’enregistrer.',
        );
      } else {
        setStatusMsg(
          'Position GPS détectée. Précisez manuellement votre pays, région, commune ou quartier si nécessaire.',
        );
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Impossible d’accéder à la localisation GPS. Vérifiez les autorisations de votre appareil.';
      setErrorMsg(message);
    } finally {
      setDetecting(false);
    }
  };

  const handleSaveClick = async () => {
    setErrorMsg('');
    const normalized = normalizeSmartLocation(value);
    saveSmartLocation(normalized, userId);
    if (!onSave) {
      setDetectedPendingValidation(false);
      setStatusMsg('Localisation enregistrée sur cet appareil.');
      return;
    }
    setSavingLocal(true);
    try {
      await onSave(normalized);
      setDetectedPendingValidation(false);
      setStatusMsg('Localisation enregistrée et conservée pour vos prochaines annonces.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer la localisation pour le moment.',
      );
    } finally {
      setSavingLocal(false);
    }
  };

  const updateField = (field: 'country' | 'region' | 'commune' | 'quartier', val: string) => {
    const next: SmartLocationValue = {
      ...value,
      [field]: val,
      city: field === 'commune' ? val || value.region : field === 'region' && !value.commune ? val : value.city,
    };
    onChange(next);
    setStatusMsg('');
  };

  const isBusySaving = saving || savingLocal;

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/60 ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3.5'
      } ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="min-w-0 flex items-start gap-2">
          <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-slate-900 dark:text-slate-100`}>
              {title}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {summary
                ? summary
                : hasCoords
                  ? `GPS : ${value.lat!.toFixed(5)}, ${value.lng!.toFixed(5)}`
                  : 'Optionnelle — détectez votre position automatiquement ou saisissez-la.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleDetect()}
          disabled={detecting}
          className={`${
            compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[42px] px-4 text-xs sm:text-sm'
          } rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition-colors disabled:opacity-60`}
        >
          {detecting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Détection...</span>
            </>
          ) : (
            <>
              <LocateFixed className="w-4 h-4 shrink-0" />
              <span>Détecter ma position</span>
            </>
          )}
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && !errorMsg && (
        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{statusMsg}</span>
        </div>
      )}

      {compact && !showFields && (
        <button
          type="button"
          onClick={() => setShowFields(true)}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
        >
          <PencilLine className="w-3.5 h-3.5" />
          Saisir ou corriger manuellement
        </button>
      )}

      {showFields && (
        <div className="space-y-2.5">
          {detectedPendingValidation && (summary || hasCoords) && (
            <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 text-xs text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                {summary ? `Zone détectée : ${summary}` : 'Coordonnées GPS prêtes'}
              </span>
              {hasCoords && (
                <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                  {value.lat!.toFixed(5)}, {value.lng!.toFixed(5)}
                </span>
              )}
            </div>
          )}

          <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2 gap-2' : 'sm:grid-cols-2 gap-3'}`}>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Pays
              </label>
              <input
                type="text"
                value={value.country}
                onChange={(e) => updateField('country', e.target.value)}
                placeholder="Ex : Sénégal"
                maxLength={80}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Région
              </label>
              <input
                type="text"
                value={value.region}
                onChange={(e) => updateField('region', e.target.value)}
                placeholder="Ex : Dakar"
                maxLength={80}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Commune / Ville
              </label>
              <input
                type="text"
                value={value.commune}
                onChange={(e) => updateField('commune', e.target.value)}
                placeholder="Ex : Dakar-Plateau"
                maxLength={80}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Quartier
              </label>
              <input
                type="text"
                value={value.quartier}
                onChange={(e) => updateField('quartier', e.target.value)}
                placeholder="Ex : Médina, Liberté 6..."
                maxLength={80}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
          </div>

          {hasCoords && !detectedPendingValidation && (
            <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              Coordonnées enregistrées : {value.lat!.toFixed(5)}, {value.lng!.toFixed(5)}
            </p>
          )}

          {onSave && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Vous pouvez corriger ces informations à tout moment.
              </span>
              <button
                type="button"
                disabled={isBusySaving}
                onClick={() => void handleSaveClick()}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60"
              >
                {isBusySaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Enregistrement...
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    {saveLabel}
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
