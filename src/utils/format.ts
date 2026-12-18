import { MEDIA_ASSETS, resolveBundledAssetUrl } from '../data/mediaAssets';

export function formatXOF(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('fr-FR').format(safe)} FCFA`;
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'id';
}

export function clampStr(raw: string, maxLength: number): string {
  return raw.trim().slice(0, maxLength);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${Math.round(bytes)} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function formatRelativeDate(value: unknown): string {
  if (!value) return 'À l’instant';
  let date: Date | null = null;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  } else if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'string' || typeof value === 'number') {
    date = new Date(value);
  }
  if (!date || Number.isNaN(date.getTime())) return 'Récent';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'À l’instant';
  if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

export function isSafeMediaUrl(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/uploads/') || url.startsWith('/src/assets/') || url.startsWith('/assets/') || url.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const DEFAULT_SHOP_PLACEHOLDER = MEDIA_ASSETS.shopDakarMode;
export const DEFAULT_PRODUCT_PLACEHOLDER = MEDIA_ASSETS.productBoubouWax;

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');

export function hasApiBackend(): boolean {
  if (API_BASE_URL) return true;
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) {
    return false;
  }
  return true;
}

export function getApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

export function resolveMediaUrl(url?: string | null, fallback = DEFAULT_PRODUCT_PLACEHOLDER): string {
  const resolved = resolveBundledAssetUrl(url);
  if (!resolved) return fallback;
  if (resolved.startsWith('/uploads/') && API_BASE_URL) {
    return `${API_BASE_URL}${resolved}`;
  }
  return resolved;
}

export const DEMO_SHOP_IDS = new Set([
  'shop_teranga_wax',
  'shop_almadies_tech',
  'shop_niayes_botanica',
  'shop_goree_artisanat',
  'shop_gorée_artisanat',
]);

export function resolveShopAvatarUrl(
  shop: { id: string; ownerId: string; logoUrl?: string } | undefined,
  currentUid?: string | null,
  accountPhotoUrl?: string | null,
  fallbackUrl?: string,
): string {
  if (!shop) return resolveMediaUrl(fallbackUrl, DEFAULT_SHOP_PLACEHOLDER);
  const isMyCustomShop = Boolean(currentUid && shop.ownerId === currentUid && !DEMO_SHOP_IDS.has(shop.id));
  const isLegacyOrBundled = Boolean(
    !shop.logoUrl ||
      shop.logoUrl.startsWith('/src/assets/') ||
      shop.logoUrl === DEFAULT_SHOP_PLACEHOLDER,
  );
  if (isMyCustomShop && accountPhotoUrl && isLegacyOrBundled) {
    return resolveMediaUrl(accountPhotoUrl, DEFAULT_SHOP_PLACEHOLDER);
  }
  return resolveMediaUrl(shop.logoUrl || fallbackUrl, DEFAULT_SHOP_PLACEHOLDER);
}

export function getFriendlyErrorMessage(err: unknown, fallback = 'Une erreur est survenue. Veuillez réessayer.'): string {
  let raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return fallback;
  let wasStructuredFirestoreError = false;
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    wasStructuredFirestoreError = true;
    try {
      const parsed = JSON.parse(raw) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        raw = parsed.error;
      }
    } catch {
      // keep raw
    }
  }
  if (raw.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return host
      ? `Le domaine « ${host} » doit être ajouté dans Firebase Authentication → Domaines autorisés.`
      : 'Ce domaine doit être ajouté dans Firebase Authentication → Domaines autorisés.';
  }
  if (raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
    return 'Permissions insuffisantes ou session non vérifiée pour effectuer cette action.';
  }
  if (raw.includes('Quota exceeded') || raw.includes('resource-exhausted')) {
    return 'Quota quotidien atteint. Réessayez plus tard.';
  }
  if (/invalid api.*key/i.test(raw)) {
    return 'Clé API ImgBB invalide (VITE_IMGBB_API_KEY) : vérifiez votre clé API v1 sur api.imgbb.com ou configurez Supabase Storage.';
  }
  if (raw.includes('the client is offline') || raw.includes('Failed to fetch') || raw.includes('NetworkError')) {
    return 'Connexion réseau interrompue. Vérifiez votre connexion Internet.';
  }
  return wasStructuredFirestoreError ? fallback : raw;
}

export const PAYMENT_METHOD_LABELS: Record<string, { label: string; subtitle: string }> = {
  wave: { label: 'Wave Business', subtitle: 'Paiement marchand instantané Wave Business · 0% frais' },
  cod: { label: 'Paiement à la livraison', subtitle: 'Espèces ou mobile à la réception' },
};

export const PAYMENT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'En attente', tone: 'text-amber-700 dark:text-amber-400' },
  paid: { label: 'Payé', tone: 'text-emerald-700 dark:text-emerald-400' },
  succeeded: { label: 'Payé', tone: 'text-emerald-700 dark:text-emerald-400' },
  refunded: { label: 'Remboursé', tone: 'text-amber-700 dark:text-amber-400' },
  failed: { label: 'Échoué', tone: 'text-rose-700 dark:text-rose-400' },
};

export const ORDER_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'En attente', tone: 'text-amber-700 dark:text-amber-400' },
  confirmed: { label: 'Confirmée', tone: 'text-sky-700 dark:text-sky-400' },
  preparing: { label: 'En préparation', tone: 'text-indigo-700 dark:text-indigo-400' },
  in_delivery: { label: 'En livraison', tone: 'text-emerald-700 dark:text-emerald-400' },
  delivered: { label: 'Livrée', tone: 'text-emerald-800 dark:text-emerald-300' },
  cancelled: { label: 'Annulée', tone: 'text-slate-600 dark:text-slate-400' },
  disputed: { label: 'Réclamation', tone: 'text-rose-700 dark:text-rose-400' },
  refunded: { label: 'Remboursée', tone: 'text-amber-700 dark:text-amber-400' },
};

export const REPORT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  open: { label: 'Ouvert', tone: 'text-amber-700 dark:text-amber-400' },
  investigating: { label: 'En cours', tone: 'text-sky-700 dark:text-sky-400' },
  resolved: { label: 'Résolu', tone: 'text-emerald-700 dark:text-emerald-400' },
  dismissed: { label: 'Ignoré', tone: 'text-slate-500 dark:text-slate-400' },
};
