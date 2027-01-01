export interface VideoMetadataInfo {
  duration: number;
  width: number;
  height: number;
}

const MAX_COVER_WIDTH = 960;

function loadVideoElement(source: File | string): Promise<{ video: HTMLVideoElement; revoke?: () => void }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    let objectUrl: string | undefined;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    if (typeof source === 'string') {
      if (!source.startsWith('blob:') && !source.startsWith('data:')) {
        video.crossOrigin = 'anonymous';
      }
      video.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      video.src = objectUrl;
    }

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
    };

    const timer = window.setTimeout(() => {
      cleanup();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('Délai dépassé lors de la lecture de la vidéo.'));
    }, 10000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve({
        video,
        revoke: objectUrl ? () => URL.revokeObjectURL(objectUrl!) : undefined,
      });
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('Impossible de lire la vidéo pour extraire une image.'));
    };
  });
}

function seekVideo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.05), targetTime));
    if (Math.abs(video.currentTime - clamped) < 0.05 && video.readyState >= 2) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      video.onseeked = null;
      video.onerror = null;
      reject(new Error('Impossible de se positionner sur cette image de la vidéo.'));
    }, 8000);

    video.onseeked = () => {
      window.clearTimeout(timer);
      video.onseeked = null;
      video.onerror = null;
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      video.onseeked = null;
      video.onerror = null;
      reject(new Error('Erreur lors du décodage de cette image.'));
    };
    try {
      video.currentTime = clamped;
    } catch {
      window.clearTimeout(timer);
      reject(new Error('Navigation vidéo non prise en charge sur ce fichier.'));
    }
  });
}

export async function probeVideoMetadata(source: File | string): Promise<VideoMetadataInfo> {
  const { video, revoke } = await loadVideoElement(source);
  try {
    return {
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      width: video.videoWidth || 0,
      height: video.videoHeight || 0,
    };
  } finally {
    video.src = '';
    revoke?.();
  }
}

export async function extractVideoFrame(
  source: File | string,
  timeSec?: number,
): Promise<File> {
  const { video, revoke } = await loadVideoElement(source);
  try {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const desired =
      typeof timeSec === 'number' && Number.isFinite(timeSec)
        ? timeSec
        : Math.min(1, duration > 0 ? duration * 0.15 : 0.1);
    await seekVideo(video, desired);

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      throw new Error('Dimensions vidéo indisponibles pour la capture.');
    }
    const scale = vw > MAX_COVER_WIDTH ? MAX_COVER_WIDTH / vw : 1;
    const cw = Math.max(1, Math.round(vw * scale));
    const ch = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Impossible d’initialiser la capture d’image.');
    }
    ctx.drawImage(video, 0, 0, cw, ch);

    let blob: Blob | null = null;
    try {
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88),
      );
    } catch {
      throw new Error(
        'Le serveur vidéo bloque l’extraction directe. Importez une image de couverture depuis votre galerie.',
      );
    }
    if (!blob) {
      throw new Error('Impossible de générer l’image de couverture.');
    }
    return new File([blob], `cover_${Date.now()}.jpg`, { type: 'image/jpeg' });
  } finally {
    video.src = '';
    revoke?.();
  }
}
