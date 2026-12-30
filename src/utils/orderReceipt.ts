/**
 * Deterministic short receipt code generator for CHOP-CONNECT orders.
 * Produces compact human-friendly codes like "34#P" or "45#F".
 */

const RECEIPT_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function hashString(input: string): number {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash >>> 0;
}

export function generateUniqueOrderReceiptCode(orderId: string): string {
  const clean = String(orderId || '').trim();
  if (!clean) return '00#A';
  const h = hashString(clean);
  const numberPart = (h % 90) + 10; // 10..99 (2 digits like 34, 45)
  const letterIdx = Math.floor(h / 97) % RECEIPT_LETTERS.length;
  const letter = RECEIPT_LETTERS.charAt(letterIdx) || 'P';
  return `${numberPart}#${letter}`;
}

export function getOrderReceiptCode(order: { id?: string | null; receiptCode?: string | null }): string {
  const existing = typeof order.receiptCode === 'string' ? order.receiptCode.trim() : '';
  if (existing && /^\d{2,4}#[A-Z0-9]{1,2}$/.test(existing)) {
    return existing;
  }
  if (existing && existing.length <= 16) {
    return existing;
  }
  return generateUniqueOrderReceiptCode(order.id || '');
}
