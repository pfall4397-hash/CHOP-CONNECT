export function buildSecureOrderQrUrl(orderId: string): string {
  const safeId = encodeURIComponent(orderId.trim());
  if (typeof window === 'undefined') {
    return `#order-${safeId}`;
  }
  return `${window.location.origin}${window.location.pathname}#order-${safeId}`;
}

export function extractOrderIdFromQrInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const hashMatch = /#order-([a-zA-Z0-9_-]{3,128})/.exec(trimmed);
  if (hashMatch) {
    return decodeURIComponent(hashMatch[1]);
  }

  const queryMatch = /[?&]orderId=([a-zA-Z0-9_-]{3,128})/.exec(trimmed);
  if (queryMatch) {
    return decodeURIComponent(queryMatch[1]);
  }

  if (/^order-[a-zA-Z0-9_-]{3,128}$/.test(trimmed)) {
    return trimmed.slice(6);
  }

  if (/^[a-zA-Z0-9_-]{6,128}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}
