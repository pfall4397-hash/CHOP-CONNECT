/**
 * Rapprochement sécurisé des contacts (opt-in explicite uniquement).
 * - Les numéros bruts NE SONT JAMAIS envoyés au serveur ni stockés dans Firestore.
 * - Seules des empreintes SHA-256 tronquées (salées avec le préfixe applicatif)
 *   sont conservées localement / comparées de façon confidentielle.
 */

const STORAGE_HASHES_KEY = 'chopconnect_contact_hashes_v1';
const STORAGE_CONSENT_KEY = 'chopconnect_contact_consent_v1';
const HASH_SALT = 'chopconnect-sn-v1:';

export function normalizePhoneNumber(raw?: string): string {
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  // Normalisation Sénégal (+221)
  if (digits.startsWith('00221')) digits = digits.slice(5);
  else if (digits.startsWith('221') && digits.length >= 12) digits = digits.slice(3);
  // 9 chiffres locaux au Sénégal (77, 78, 76, 70, 75, 33...)
  if (digits.length >= 9) {
    digits = digits.slice(-9);
  }
  return digits;
}

export async function hashPhoneSha256(rawPhone?: string): Promise<string> {
  const normalized = normalizePhoneNumber(rawPhone);
  if (normalized.length < 7) return '';
  const data = new TextEncoder().encode(`${HASH_SALT}${normalized}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback déterministe minimal uniquement si WebCrypto indisponible
  let h1 = 0x811c9dc5;
  for (let i = 0; i < data.length; i += 1) {
    h1 ^= data[i];
    h1 = Math.imul(h1, 0x01000193);
  }
  return `fb_${(h1 >>> 0).toString(16).padStart(8, '0')}_${normalized.length}`;
}

export function hasContactMatchConsent(): boolean {
  try {
    return localStorage.getItem(STORAGE_CONSENT_KEY) === 'granted';
  } catch {
    return false;
  }
}

export function saveContactMatchConsent(granted: boolean): void {
  try {
    if (granted) {
      localStorage.setItem(STORAGE_CONSENT_KEY, 'granted');
    } else {
      localStorage.removeItem(STORAGE_CONSENT_KEY);
      localStorage.removeItem(STORAGE_HASHES_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadMatchedContactHashes(): Set<string> {
  try {
    if (!hasContactMatchConsent()) return new Set();
    const raw = localStorage.getItem(STORAGE_HASHES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

export function saveMatchedContactHashes(hashes: string[]): void {
  try {
    const unique = Array.from(new Set(hashes.filter(Boolean))).slice(0, 500);
    localStorage.setItem(STORAGE_HASHES_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage quota errors
  }
}

export function supportsContactPickerApi(): boolean {
  if (typeof navigator === 'undefined') return false;
  return 'contacts' in navigator && 'select' in (navigator as Navigator & { contacts: { select?: unknown } }).contacts;
}

/**
 * Demande explicitement au navigateur de sélectionner des contacts via l'API native
 * Contact Picker (Chrome Android / iOS compatible). Retourne uniquement les hashes SHA-256.
 */
export async function pickAndHashContacts(): Promise<{
  supported: boolean;
  addedCount: number;
  totalHashes: number;
}> {
  if (!supportsContactPickerApi()) {
    return { supported: false, addedCount: 0, totalHashes: loadMatchedContactHashes().size };
  }
  const nav = navigator as Navigator & {
    contacts: {
      select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ tel?: string[] }>>;
    };
  };
  const selected = await nav.contacts.select(['tel'], { multiple: true });
  const existing = loadMatchedContactHashes();
  let addedCount = 0;

  for (const contact of selected || []) {
    for (const tel of contact.tel || []) {
      const h = await hashPhoneSha256(tel);
      if (h && !existing.has(h)) {
        existing.add(h);
        addedCount += 1;
      }
    }
  }
  saveContactMatchConsent(true);
  const all = Array.from(existing);
  saveMatchedContactHashes(all);
  return { supported: true, addedCount, totalHashes: all.length };
}

/**
 * Permet d'ajouter manuellement un ou plusieurs numéros de téléphone à hacher localement
 * lorsque l'API Contact Picker n'est pas disponible sur le navigateur.
 */
export async function addManualPhonesToHashes(rawText: string): Promise<{
  addedCount: number;
  totalHashes: number;
}> {
  const tokens = rawText
    .split(/[\s,;|\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const existing = loadMatchedContactHashes();
  let addedCount = 0;
  for (const token of tokens) {
    const h = await hashPhoneSha256(token);
    if (h && !existing.has(h)) {
      existing.add(h);
      addedCount += 1;
    }
  }
  if (addedCount > 0 || existing.size > 0) {
    saveContactMatchConsent(true);
  }
  const all = Array.from(existing);
  saveMatchedContactHashes(all);
  return { addedCount, totalHashes: all.length };
}

export function clearContactMatchData(): void {
  saveContactMatchConsent(false);
}
