export type PermissionStatusState = 'granted' | 'denied' | 'prompt' | 'unknown' | 'unsupported';

export function isAppleDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isTouchMac = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  return /iPhone|iPad|iPod|Macintosh|Safari/i.test(ua) || isTouchMac;
}

export function getMediaErrorMessage(
  err: unknown,
  target: 'camera' | 'microphone' | 'both' = 'both',
): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'L’accès à la caméra et au microphone nécessite une connexion sécurisée (HTTPS).';
  }
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const label =
    target === 'camera'
      ? 'à la caméra'
      : target === 'microphone'
        ? 'au microphone'
        : 'à la caméra et au microphone';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    if (isAppleDevice()) {
      return `Accès ${label} refusé. Sur Apple / Safari, touchez « AA » dans la barre d’adresse (ou Réglages → Safari → Caméra / Micro) puis autorisez ce site.`;
    }
    return `Accès ${label} refusé. Autorisez la permission dans la barre d’adresse de votre navigateur puis réessayez.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return target === 'camera'
      ? 'Aucune caméra détectée sur cet appareil.'
      : target === 'microphone'
        ? 'Aucun microphone détecté sur cet appareil.'
        : 'Caméra ou microphone introuvable sur cet appareil.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return `Impossible d’accéder ${label} : le périphérique est peut-être déjà utilisé par une autre application.`;
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return `Les réglages ${label} demandés ne sont pas pris en charge par cet appareil.`;
  }
  return `Accès ${label} indisponible sur cet appareil.`;
}

export async function requestMediaStream(options: {
  video?: boolean | 'environment' | 'user';
  audio?: boolean;
}): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('La caméra et le microphone ne sont pas pris en charge sur ce navigateur.');
  }
  const wantVideo = Boolean(options.video);
  const wantAudio = Boolean(options.audio);

  const primaryConstraints: MediaStreamConstraints = {
    audio: wantAudio ? { echoCancellation: true, noiseSuppression: true } : false,
    video:
      options.video === 'environment' || options.video === 'user'
        ? { facingMode: { ideal: options.video } }
        : wantVideo,
  };

  try {
    return await navigator.mediaDevices.getUserMedia(primaryConstraints);
  } catch (err) {
    const name = err instanceof DOMException || err instanceof Error ? err.name : '';
    if (
      name === 'OverconstrainedError' ||
      name === 'ConstraintNotSatisfiedError' ||
      name === 'TypeError'
    ) {
      return await navigator.mediaDevices.getUserMedia({
        audio: wantAudio,
        video: wantVideo,
      });
    }
    throw err;
  }
}

export async function probeMediaPermission(
  target: 'camera' | 'microphone' | 'both',
): Promise<'granted'> {
  try {
    const stream = await requestMediaStream({
      video: target === 'camera' || target === 'both' ? 'user' : false,
      audio: target === 'microphone' || target === 'both',
    });
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (err) {
    throw new Error(getMediaErrorMessage(err, target));
  }
}

export async function querySinglePermission(
  name: 'camera' | 'microphone' | 'geolocation',
): Promise<PermissionStatusState> {
  if (typeof navigator === 'undefined') return 'unsupported';
  if (name === 'geolocation' && !navigator.geolocation) return 'unsupported';
  if ((name === 'camera' || name === 'microphone') && !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  if (!navigator.permissions?.query) return 'unknown';
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'unknown';
  } catch {
    // Apple Safari throws TypeError on 'camera' and 'microphone' queries
    return 'unknown';
  }
}

export function getSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = isAppleDevice()
    ? ['video/mp4', 'video/webm;codecs=vp8', 'video/webm']
    : ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

export function getSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = isAppleDevice()
    ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}
