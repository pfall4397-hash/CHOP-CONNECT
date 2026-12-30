import type { Product } from '../types/shopconnect';

export const VIDEO_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface VideoCooldownStatus {
  canPublish: boolean;
  remainingMs: number;
  elapsedPct: number;
  lastPublishedAtMs: number | null;
  nextAllowedAtMs: number | null;
  nextAllowedLabel: string;
}

export function toTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === 'object') {
    const rec = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof rec.toMillis === 'function') {
      const ms = rec.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof rec.seconds === 'number' && Number.isFinite(rec.seconds)) {
      return rec.seconds * 1000;
    }
    if (typeof rec._seconds === 'number' && Number.isFinite(rec._seconds)) {
      return rec._seconds * 1000;
    }
  }
  return null;
}

export function formatNextVideoAllowedTime(nextAllowedAtMs: number | null): string {
  if (!nextAllowedAtMs) return '';
  const d = new Date(nextAllowedAtMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRemainingDuration(remainingMs: number): string {
  if (remainingMs <= 0) return '0 min';
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins} min`;
  return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
}

export function computeVideoCooldownStatus(params: {
  products: Product[];
  ownerId?: string | null;
  lastVideoPublishedAt?: unknown;
  serverLastVideoMs?: number | null;
  isAdmin?: boolean;
  nowMs?: number;
}): VideoCooldownStatus {
  if (params.isAdmin) {
    return {
      canPublish: true,
      remainingMs: 0,
      elapsedPct: 100,
      lastPublishedAtMs: null,
      nextAllowedAtMs: null,
      nextAllowedLabel: '',
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  let latestMs: number | null = null;

  const userStampMs = toTimestampMs(params.lastVideoPublishedAt);
  if (userStampMs !== null) {
    latestMs = latestMs === null ? userStampMs : Math.max(latestMs, userStampMs);
  }

  if (typeof params.serverLastVideoMs === 'number' && Number.isFinite(params.serverLastVideoMs)) {
    latestMs = latestMs === null ? params.serverLastVideoMs : Math.max(latestMs, params.serverLastVideoMs);
  }

  if (params.ownerId) {
    for (const p of params.products) {
      if (p.ownerId === params.ownerId && (p.mediaType === 'video' || Boolean(p.videoUrl))) {
        const ms = toTimestampMs(p.createdAt);
        if (ms !== null) {
          latestMs = latestMs === null ? ms : Math.max(latestMs, ms);
        }
      }
    }
  }

  if (latestMs === null) {
    return {
      canPublish: true,
      remainingMs: 0,
      elapsedPct: 100,
      lastPublishedAtMs: null,
      nextAllowedAtMs: null,
      nextAllowedLabel: '',
    };
  }

  const nextAllowedAtMs = latestMs + VIDEO_COOLDOWN_MS;
  const remainingMs = Math.max(0, nextAllowedAtMs - nowMs);
  const elapsedMs = Math.max(0, VIDEO_COOLDOWN_MS - remainingMs);
  const elapsedPct = Math.max(0, Math.min(100, Math.round((elapsedMs / VIDEO_COOLDOWN_MS) * 100)));

  return {
    canPublish: remainingMs <= 0,
    remainingMs,
    elapsedPct,
    lastPublishedAtMs: latestMs,
    nextAllowedAtMs: remainingMs > 0 ? nextAllowedAtMs : null,
    nextAllowedLabel: remainingMs > 0 ? formatNextVideoAllowedTime(nextAllowedAtMs) : '',
  };
}
