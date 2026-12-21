import { isAppleDevice, type PermissionStatusState } from './mediaPermissions';

export interface NotificationCategoryPrefs {
  messages: boolean;
  orders: boolean;
  followedProducts: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationCategoryPrefs = {
  messages: true,
  orders: true,
  followedProducts: true,
};

export function getNotificationPermissionState(): PermissionStatusState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

export async function requestBrowserNotificationPermission(): Promise<{
  state: PermissionStatusState;
  message?: string;
}> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return {
      state: 'unsupported',
      message: 'Les notifications du navigateur ne sont pas prises en charge sur cet appareil.',
    };
  }
  if (!window.isSecureContext) {
    return {
      state: 'unsupported',
      message: 'Les notifications nécessitent une connexion sécurisée (HTTPS).',
    };
  }
  if (Notification.permission === 'granted') {
    return { state: 'granted' };
  }
  if (Notification.permission === 'denied') {
    return {
      state: 'denied',
      message: isAppleDevice()
        ? 'Notifications bloquées. Sur Apple / Safari, ouvrez Réglages du site web → Notifications → Autoriser.'
        : 'Notifications bloquées. Autorisez-les dans la barre d’adresse de votre navigateur.',
    };
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') return { state: 'granted' };
    if (result === 'denied') {
      return {
        state: 'denied',
        message: isAppleDevice()
          ? 'Notifications refusées. Sur Apple / Safari, activez-les dans Réglages → Notifications.'
          : 'Notifications refusées. Vous pouvez les activer plus tard dans les paramètres du navigateur.',
      };
    }
    return { state: 'prompt' };
  } catch {
    return {
      state: 'denied',
      message: 'Impossible de demander l’autorisation de notification sur ce navigateur.',
    };
  }
}

export function showBrowserNotification(params: {
  title: string;
  body: string;
  tag?: string;
  onClick?: () => void;
}): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;

  try {
    const notif = new Notification(params.title, {
      body: params.body,
      tag: params.tag,
    });
    if (params.onClick) {
      notif.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore focus restrictions
        }
        params.onClick?.();
        notif.close();
      };
    }
  } catch {
    // Fallback for browsers that require a ServiceWorkerRegistration for notifications
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(params.title, {
            body: params.body,
            tag: params.tag,
          }),
        )
        .catch(() => {});
    }
  }
}

export function loadNotificationPrefs(uid?: string | null): NotificationCategoryPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const raw = localStorage.getItem(`shopconnect_notif_prefs_${uid || 'guest'}`);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationCategoryPrefs>;
    return {
      messages: parsed.messages !== false,
      orders: parsed.orders !== false,
      followedProducts: parsed.followedProducts !== false,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(
  uid: string | null | undefined,
  prefs: NotificationCategoryPrefs,
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`shopconnect_notif_prefs_${uid || 'guest'}`, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSeenProductIds(uid: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(`shopconnect_seen_products_${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function saveSeenProductIds(uid: string, ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(ids).slice(-150);
    localStorage.setItem(`shopconnect_seen_products_${uid}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}
