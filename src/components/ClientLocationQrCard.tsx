import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { MapPin, Navigation, ExternalLink, Copy, Check, QrCode } from 'lucide-react';

export interface GeoCoords {
  lat: number;
  lng: number;
}

export function buildClientLocationUrl(params: {
  lat?: number;
  lng?: number;
  address?: string;
  city?: string;
}): string {
  if (
    typeof params.lat === 'number' &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng)
  ) {
    return `https://maps.google.com/?q=${params.lat.toFixed(6)},${params.lng.toFixed(6)}`;
  }
  const textQuery = [params.address?.trim(), params.city?.trim()].filter(Boolean).join(', ');
  if (!textQuery) return '';
  return `https://maps.google.com/?q=${encodeURIComponent(textQuery)}`;
}

export function requestBrowserLocation(options?: {
  timeout?: number;
  maximumAge?: number;
  enableHighAccuracy?: boolean;
}): Promise<GeoCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('La géolocalisation n’est pas prise en charge par ce navigateur.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Autorisation de localisation refusée. Activez le GPS dans votre navigateur.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Délai dépassé lors de la détection GPS. Réessayez à l’extérieur.'));
        } else {
          reject(new Error('Position GPS temporairement indisponible.'));
        }
      },
      {
        enableHighAccuracy: options?.enableHighAccuracy ?? true,
        timeout: options?.timeout ?? 12000,
        maximumAge: options?.maximumAge ?? 60000,
      },
    );
  });
}

interface ClientLocationQrCardProps {
  title?: string;
  subtitle?: string;
  lat?: number;
  lng?: number;
  address?: string;
  city?: string;
  compact?: boolean;
  locating?: boolean;
  onCaptureGps?: () => void;
  captureLabel?: string;
}

export function ClientLocationQrCard({
  title = 'QR Code de localisation client',
  subtitle,
  lat,
  lng,
  address,
  city,
  compact = false,
  locating = false,
  onCaptureGps,
  captureLabel,
}: ClientLocationQrCardProps) {
  const [copied, setCopied] = useState(false);

  const hasExactGps =
    typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng);
  const mapUrl = buildClientLocationUrl({ lat, lng, address, city });

  const handleCopy = async () => {
    if (!mapUrl || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(mapUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="shrink-0 flex justify-center">
          {mapUrl ? (
            <div className="p-2 bg-white rounded-xl border border-slate-200 shadow-xs inline-block">
              <QRCodeSVG
                value={mapUrl}
                size={compact ? 112 : 136}
                level="M"
                bgColor="#ffffff"
                fgColor="#0f172a"
                includeMargin={false}
              />
            </div>
          ) : (
            <div
              className={`rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center text-center p-3 ${
                compact ? 'w-[128px] h-[128px]' : 'w-[152px] h-[152px]'
              }`}
            >
              <QrCode className="w-7 h-7 text-slate-400 mb-1.5" />
              <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                Activez le GPS pour générer votre QR Code
              </span>
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{title}</span>
              </h4>
              {hasExactGps ? (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                  GPS exact
                </span>
              ) : mapUrl ? (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                  Adresse texte
                </span>
              ) : null}
            </div>

            {subtitle && (
              <p className="text-xs text-slate-600 dark:text-slate-400">{subtitle}</p>
            )}

            {hasExactGps && lat !== undefined && lng !== undefined ? (
              <p className="text-xs font-mono-num text-slate-700 dark:text-slate-300">
                Coordonnées : {lat.toFixed(6)}, {lng.toFixed(6)}
                {city ? ` · ${city}` : ''}
              </p>
            ) : address || city ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {[address, city].filter(Boolean).join(', ')}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onCaptureGps && (
              <button
                type="button"
                disabled={locating}
                onClick={onCaptureGps}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Navigation className="w-3.5 h-3.5" />
                {locating
                  ? 'Localisation...'
                  : captureLabel || (hasExactGps ? 'Actualiser ma position GPS' : 'Partager ma position GPS')}
              </button>
            )}

            {mapUrl && (
              <>
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Voir sur la carte
                </a>

                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Lien copié' : 'Copier'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
