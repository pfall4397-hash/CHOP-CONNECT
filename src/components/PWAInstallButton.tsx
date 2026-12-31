import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Share,
  Smartphone,
  X,
  Check,
  ExternalLink,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'settings';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const currentUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    if (!currentUrl || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const guideModal = showGuide && (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-title"
      onClick={() => setShowGuide(false)}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="./pwa-192x192.png"
              alt="SHOP CONNECT"
              className="w-12 h-12 rounded-2xl object-cover shadow-sm shrink-0"
            />
            <div>
              <h2 id="pwa-install-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                Installer SHOP CONNECT
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sur votre téléphone, comme une vraie application
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            aria-label="Fermer"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInstallable && (
          <button
            type="button"
            onClick={async () => {
              const accepted = await install();
              if (accepted) setShowGuide(false);
            }}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4" />
            Installer maintenant
          </button>
        )}

        <div className="space-y-3">
          {/* Android */}
          <div
            className={`rounded-2xl border p-4 space-y-1.5 ${
              !isIOS
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-600" />
              Android (Chrome ou Edge)
            </p>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-decimal list-inside">
              <li>Ouvrez cette page dans Chrome sur votre téléphone.</li>
              <li>Appuyez sur le menu <strong>⋮</strong> en haut à droite.</li>
              <li>
                Choisissez <strong>« Installer l’application »</strong> ou{' '}
                <strong>« Ajouter à l’écran d’accueil »</strong>.
              </li>
            </ol>
          </div>

          {/* iPhone / iPad */}
          <div
            className={`rounded-2xl border p-4 space-y-1.5 ${
              isIOS
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Share className="w-4 h-4 text-emerald-600" />
              iPhone / iPad (Safari)
            </p>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-decimal list-inside">
              <li>Ouvrez cette page dans Safari.</li>
              <li>Appuyez sur le bouton <strong>Partager</strong> en bas de l’écran.</li>
              <li>
                Sélectionnez <strong>« Sur l’écran d’accueil »</strong> puis <strong>Ajouter</strong>.
              </li>
            </ol>
          </div>

          {/* Android APK */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-2.5">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Générer un fichier Android (.apk)
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              L’application est prête au format PWA pour être convertie en fichier <strong>.apk</strong> signé via{' '}
              <strong>PWABuilder</strong> ou <strong>Bubblewrap</strong> à partir de votre adresse HTTPS publiée.
            </p>
            {currentUrl && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={currentUrl}
                  aria-label="Adresse HTTPS de l'application"
                  className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-mono text-slate-700 dark:text-slate-200"
                />
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 shrink-0"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUrl ? 'Copié' : 'Copier'}
                </button>
              </div>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <ExternalLink className="w-3 h-3 shrink-0" />
              pwabuilder.com → Collez le lien → Package for stores → Android (.apk)
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  if (variant === 'settings') {
    return (
      <>
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 lg:col-span-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <img
                src="./pwa-192x192.png"
                alt="SHOP CONNECT"
                className="w-12 h-12 rounded-2xl object-cover shadow-sm shrink-0"
              />
              <div className="space-y-0.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  Application mobile (Android / iPhone)
                  {isInstalled && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Installée
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Installez SHOP CONNECT sur votre écran d’accueil pour un accès rapide en plein écran et hors ligne.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={handlePrimaryClick}
                  className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  {isInstallable ? 'Installer l’application' : 'Installer sur téléphone'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <Smartphone className="w-4 h-4 text-emerald-600" />
                {isInstalled ? 'Guide & fichier .apk' : 'Obtenir le fichier .apk'}
              </button>
            </div>
          </div>
        </section>
        {guideModal}
      </>
    );
  }

  if (isInstalled) return null;

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        aria-label="Installer l'application"
        title="Installer l'application sur téléphone"
        className="glass-icon-btn h-9 w-9 sm:h-10 sm:w-10 text-emerald-700 dark:text-emerald-400"
      >
        <Download className="w-[18px] h-[18px]" />
      </button>
      {guideModal}
    </>
  );
};
