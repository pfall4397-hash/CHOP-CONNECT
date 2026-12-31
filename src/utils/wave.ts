/**
 * Helpers for direct peer-to-peer / merchant Wave payments by phone number (Senegal).
 */

export function getWavePhoneDigits(raw?: string | null): string {
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00221') && digits.length >= 12) {
    digits = digits.slice(5);
  } else if (digits.startsWith('221') && digits.length >= 12) {
    digits = digits.slice(3);
  }
  return digits;
}

export function isValidWavePhone(raw?: string | null): boolean {
  const digits = getWavePhoneDigits(raw);
  return digits.length >= 7 && digits.length <= 15;
}

export function formatWavePhoneDisplay(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const digits = getWavePhoneDigits(trimmed);
  if (digits.length === 9 && digits.startsWith('7')) {
    return `+221 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 9)}`;
  }
  return trimmed;
}

export function maskWavePhone(raw?: string | null): string {
  const digits = getWavePhoneDigits(raw);
  if (digits.length < 4) return 'Wave';
  return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
}

export function getShopWavePhone(
  shop?: { wavePhone?: string | null; phone?: string | null } | null,
): string {
  const dedicated = (shop?.wavePhone || '').trim();
  if (dedicated) return dedicated;
  return (shop?.phone || '').trim();
}

export function isSafeWaveUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'wave.com' || host.endsWith('.wave.com');
  } catch {
    return false;
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', 'true');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
