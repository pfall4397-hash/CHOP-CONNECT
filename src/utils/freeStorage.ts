export type FreeStorageProvider = 'supabase' | 'imgbb' | 'local';

export interface CloudUploadResult {
  url: string;
  mediaType: 'image' | 'video' | 'voice';
  provider: Exclude<FreeStorageProvider, 'local'>;
  name: string;
  size: number;
}

function cleanEnvValue(raw?: string): string {
  return (raw || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeImgbbApiKey(raw?: string): string {
  let cleaned = cleanEnvValue(raw);
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const fromParam = parsed.searchParams.get('key');
      if (fromParam) cleaned = cleanEnvValue(fromParam);
    } catch {
      // ignore invalid URL
    }
  } else if (cleaned.toLowerCase().startsWith('key=')) {
    cleaned = cleanEnvValue(cleaned.slice(4));
  }
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    cleaned.length < 8 ||
    /\s/.test(cleaned) ||
    lower === 'undefined' ||
    lower === 'null' ||
    lower.includes('your_') ||
    lower.includes('votre_') ||
    lower.includes('placeholder')
  ) {
    return '';
  }
  return cleaned;
}

const SUPABASE_URL = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL).replace(/\/$/, '');
const SUPABASE_ANON_KEY = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);
const SUPABASE_BUCKET = cleanEnvValue(import.meta.env.VITE_SUPABASE_STORAGE_BUCKET) || 'shopconnect-media';
const IMGBB_API_KEY = normalizeImgbbApiKey(import.meta.env.VITE_IMGBB_API_KEY);

export function hasClientFreeCloudStorage(): boolean {
  return Boolean((SUPABASE_URL && SUPABASE_ANON_KEY) || IMGBB_API_KEY);
}

export function getClientFreeCloudProviderLabel(): string | null {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) return 'Supabase Storage (1 Go gratuit)';
  if (IMGBB_API_KEY) return 'ImgBB (photos gratuites)';
  return null;
}

function inferMediaType(file: File): 'image' | 'video' | 'voice' {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'voice';
  return 'image';
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || `media_${Date.now()}`;
}

interface XhrResponse {
  status: number;
  ok: boolean;
  responseText: string;
}

function sendXhrUpload(
  url: string,
  opts: {
    method: 'POST' | 'PUT';
    headers?: Record<string, string>;
    body: Document | XMLHttpRequestBodyInit | null;
    onProgress?: (percent: number) => void;
  },
): Promise<XhrResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(opts.method, url, true);
    if (opts.headers) {
      Object.entries(opts.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    }
    if (opts.onProgress && xhr.upload) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(99, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
          opts.onProgress?.(pct);
        }
      };
    }
    xhr.onload = () => {
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        responseText: xhr.responseText || '',
      });
    };
    xhr.onerror = () => reject(new Error('NETWORK_ERROR'));
    xhr.onabort = () => reject(new Error('ABORTED'));
    xhr.send(opts.body);
  });
}

function parseJsonSafe<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

export async function uploadToFreeCloudStorage(
  file: File,
  userId?: string | null,
  onProgress?: (percent: number) => void,
): Promise<CloudUploadResult> {
  const mediaType = inferMediaType(file);
  const safeName = sanitizeFilename(file.name);
  let lastCloudError = '';

  // 1. Supabase Storage Free Tier (1 Go gratuit — photos, vidéos, audio)
  const hasValidSupabaseUrl = /^https?:\/\/[^/\s]+/i.test(SUPABASE_URL);
  if (hasValidSupabaseUrl && SUPABASE_ANON_KEY) {
    const ownerFolder = (userId || 'public').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    const objectName = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeName}`;
    const objectPath = `${ownerFolder}/${objectName}`;

    const candidateBuckets =
      SUPABASE_BUCKET === 'shopconnect-media' ? [SUPABASE_BUCKET] : [SUPABASE_BUCKET, 'shopconnect-media'];

    for (const bucketName of candidateBuckets) {
      const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(bucketName)}/${objectPath}`;
      const baseContentType = (file.type || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
      let resp: XhrResponse;
      try {
        onProgress?.(2);
        resp = await sendXhrUpload(uploadUrl, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': baseContentType,
          },
          body: file,
          onProgress,
        });
      } catch {
        lastCloudError =
          'Impossible de joindre Supabase Storage (vérifiez l’URL VITE_SUPABASE_URL ou votre connexion Internet).';
        break;
      }
      if (resp.ok) {
        onProgress?.(100);
        const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${encodeURIComponent(bucketName)}/${objectPath}`;
        return {
          url: publicUrl,
          mediaType,
          provider: 'supabase',
          name: objectName,
          size: file.size,
        };
      }
      const errData = parseJsonSafe<{
        message?: string;
        error?: string;
        statusCode?: string | number;
      }>(resp.responseText);
      const detail = (errData.message || errData.error || '').trim();
      if (detail.toLowerCase().includes('row-level security')) {
        lastCloudError = `Accès refusé par Supabase sur le bucket « ${bucketName} » (${detail}) : vérifiez les politiques Storage INSERT/SELECT/UPDATE pour le rôle public/anon sur storage.objects.`;
      } else if (detail.toLowerCase().includes('bucket') || resp.status === 404) {
        lastCloudError = `Bucket Supabase « ${bucketName} » introuvable : créez le bucket public « shopconnect-media » dans Supabase → Storage.`;
      } else {
        lastCloudError = detail || `Échec Supabase Storage (bucket public « ${bucketName} »).`;
      }
    }
  }

  // 2. ImgBB Free Tier (photos gratuites sans carte bancaire)
  if (IMGBB_API_KEY) {
    if (mediaType !== 'image') {
      throw new Error(
        lastCloudError ||
          'ImgBB accepte uniquement les photos. Créez le bucket public Supabase « shopconnect-media » pour les vidéos et vocaux.',
      );
    }
    const formData = new FormData();
    formData.append('image', file);
    let resp: XhrResponse;
    try {
      onProgress?.(2);
      resp = await sendXhrUpload(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(IMGBB_API_KEY)}`, {
        method: 'POST',
        body: formData,
        onProgress,
      });
    } catch {
      const networkHint =
        'Impossible de joindre le service ImgBB pour téléverser la photo. Vérifiez votre connexion Internet ou désactivez un éventuel bloqueur de requêtes.';
      throw new Error(lastCloudError ? `${lastCloudError} ${networkHint}` : networkHint);
    }
    const data = parseJsonSafe<{
      success?: boolean;
      data?: { display_url?: string; url?: string };
      error?: { message?: string; code?: number };
    }>(resp.responseText);
    const finalUrl = data.data?.display_url || data.data?.url || '';
    if (!resp.ok || !data.success || !finalUrl.startsWith('https://')) {
      const apiMsg = data.error?.message || '';
      if (data.error?.code === 100 || /invalid api.*key/i.test(apiMsg)) {
        const imgbbHint =
          'Clé API ImgBB invalide (VITE_IMGBB_API_KEY) : vérifiez votre clé API v1 sur https://api.imgbb.com/ ou configurez le bucket public Supabase « shopconnect-media ».';
        throw new Error(lastCloudError ? `${lastCloudError} ${imgbbHint}` : imgbbHint);
      }
      throw new Error(apiMsg || lastCloudError || 'Échec du téléversement vers ImgBB.');
    }
    onProgress?.(100);
    return {
      url: finalUrl,
      mediaType: 'image',
      provider: 'imgbb',
      name: `${Date.now()}_${safeName}`,
      size: file.size,
    };
  }

  if (lastCloudError) {
    throw new Error(lastCloudError);
  }

  throw new Error(
    'Aucun stockage cloud gratuit configuré pour l’hébergement statique : ajoutez VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (bucket public « shopconnect-media ») ou VITE_IMGBB_API_KEY (ImgBB).',
  );
}
